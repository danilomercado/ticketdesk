import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { defer, firstValueFrom, Observable } from 'rxjs';
import { LoginResponse, User } from './auth.model';

/** Compartido por todas las pestañas: la cookie de refresh es una sola y rota en cada uso. */
const AUTH_LOCK = 'ticketdesk.auth';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  // El access token vive solo acá, en memoria: nunca en localStorage ni sessionStorage.
  private readonly session = signal<LoginResponse | null>(null);
  /** Cambia con cada login y logout: lo pedido antes ya no puede tocar la sesión. */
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
        const session = await firstValueFrom(
          this.http.post<LoginResponse>('/api/auth/login', { email, password }),
        );
        if (generation === this.generation) this.session.set(session);
        return session.user;
      });
    });
  }

  /** Las llamadas simultáneas comparten un único pedido. */
  refresh(): Observable<void> {
    return defer(() => (this.pendingRefresh ??= this.startRefresh()));
  }

  /** La sesión local se vacía ya; si la API falla, el error llega porque la cookie puede seguir viva. */
  logout(): Observable<void> {
    return defer(() => {
      this.newGeneration();
      this.session.set(null);
      return this.withLock(async () => {
        await firstValueFrom(this.http.post<void>('/api/auth/logout', null));
      });
    });
  }

  /** Vacía la sesión local sin llamar a la API: la usa errorInterceptor ante un 401 definitivo. */
  clearSession(): void {
    this.session.set(null);
  }

  private startRefresh(): Promise<void> {
    const generation = this.generation;
    const request: Promise<void> = this.withLock(async () => {
      // Hubo un login o un logout mientras se esperaba el lock: este refresh ya no corre.
      if (generation !== this.generation) return;
      try {
        const session = await firstValueFrom(
          this.http.post<LoginResponse>('/api/auth/refresh', null),
        );
        if (generation === this.generation) this.session.set(session);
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

  private newGeneration(): number {
    this.pendingRefresh = null;
    return ++this.generation;
  }

  private withLock<T>(task: () => Promise<T>): Promise<T> {
    return navigator.locks ? navigator.locks.request(AUTH_LOCK, task) : task();
  }
}
