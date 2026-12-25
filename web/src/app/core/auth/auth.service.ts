import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { defer, firstValueFrom, Observable, throwError, timeout } from 'rxjs';
import { ApiError, toApiError } from '../http/api-error';
import { LoginResponse, User } from './auth.model';

/** Compartido por todas las pestañas: la cookie de refresh es una sola y rota en cada uso. */
const AUTH_LOCK = 'ticketdesk.auth';
// Un pedido colgado retendría el lock en todas las pestañas. Costo de cortarlo: si la API ya había
// rotado la cookie, el próximo refresh cuenta como reuso y cierra la sesión.
const AUTH_TIMEOUT_MS = 15_000;

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  // El access token vive solo acá, en memoria: nunca en localStorage ni sessionStorage.
  private readonly session = signal<LoginResponse | null>(null);
  /** Cambia con cada login y con cada logout confirmado: lo pedido antes ya no toca la sesión. */
  private generation = 0;
  private pendingRefresh: Promise<void> | null = null;

  readonly user = computed(() => this.session()?.user ?? null);
  readonly role = computed(() => this.user()?.role ?? null);
  readonly token = computed(() => this.session()?.accessToken ?? null);
  readonly isLoggedIn = computed(() => this.session() !== null);

  login(email: string, password: string): Observable<User> {
    return defer(() => {
      const generation = this.newGeneration();
      return this.withLock(async () => {
        const session = await this.post<LoginResponse>('/api/auth/login', { email, password });
        if (generation === this.generation) this.session.set(session);
        return session.user;
      });
    });
  }

  /** Las llamadas simultáneas comparten un único pedido. */
  refresh(): Observable<void> {
    return defer(() => (this.pendingRefresh ??= this.startRefresh()));
  }

  /**
   * La sesión local se vacía recién cuando la API confirma: si falla, la cookie sigue viva y decir
   * que salió sería falso.
   */
  logout(): Observable<void> {
    return defer(() => {
      // No cambia al empezar: si falla, un refresh en curso tiene que conservar su token nuevo.
      const generation = this.generation;
      return this.withLock(async () => {
        await this.post<void>('/api/auth/logout');
        this.session.set(null);
        // Al confirmar: tampoco lo pedido mientras se salía. Un login posterior manda él.
        if (generation === this.generation) this.newGeneration();
      });
    });
  }

  /** La API rechazó este token. Si ya hay uno más nuevo, esa sesión no se toca. */
  clearSession(token: string): void {
    if (this.token() === token) this.session.set(null);
  }

  private startRefresh(): Promise<void> {
    const generation = this.generation;
    const request: Promise<void> = this.withLock(async () => {
      // Hubo un login o un logout mientras se esperaba el lock: este refresh ya no corre.
      if (generation !== this.generation) return;
      try {
        const session = await this.post<LoginResponse>('/api/auth/refresh');
        if (generation !== this.generation) return;
        const current = this.user();
        // La cookie es de todas las pestañas: con otra cuenta, lo pendiente saldría a su nombre.
        if (current && current.id !== session.user.id) {
          throw new ApiError(403, 'Se abrió otra cuenta en otra pestaña. Recargá la página.');
        }
        this.session.set(session);
      } catch (error) {
        // Solo un 401 dice que la sesión no sirve; red, 429 y 5xx pueden ser pasajeros.
        const rejected = (error as { status?: number }).status === 401;
        if (rejected && generation === this.generation) this.session.set(null);
        throw error;
      }
    }).finally(() => {
      if (this.pendingRefresh === request) this.pendingRefresh = null;
    });
    return request;
  }

  private post<T>(url: string, body: unknown = null): Promise<T> {
    // El timeout nace por fuera de los interceptors: se traduce acá, como una falla de red.
    const offline = () => toApiError(new HttpErrorResponse({ status: 0 }));
    const request = this.http.post<T>(url, body);
    return firstValueFrom(
      request.pipe(timeout({ first: AUTH_TIMEOUT_MS, with: () => throwError(offline) })),
    );
  }

  private newGeneration(): number {
    this.pendingRefresh = null;
    return ++this.generation;
  }

  // Sin Web Locks no se coordinan las pestañas: se asume ese límite.
  private withLock<T>(task: () => Promise<T>): Promise<T> {
    return navigator.locks ? navigator.locks.request(AUTH_LOCK, task) : task();
  }
}
