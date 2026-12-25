import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationInitStatus } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { appConfig } from '../../app.config';
import { LoginResponse } from './auth.model';
import { AuthService } from './auth.service';

const SESSION: LoginResponse = {
  accessToken: 'token-1',
  expiresAt: '2026-12-24T12:00:00Z',
  user: { id: 2, name: 'Tomás', email: 'tomas@ticketdesk.test', role: 'Tecnico', company: null },
};
const tick = () => new Promise((resolve) => setTimeout(resolve));
const fail = (status: number) => [null, { status, statusText: 'Error' }] as const;

/** Web Locks mínimo: una sola cola, como la comparten las pestañas de un mismo origen. */
function stubLocks() {
  const names: string[] = [];
  let tail: Promise<unknown> = Promise.resolve();
  const request = (name: string, task: () => Promise<unknown>) => {
    names.push(name);
    const result = tail.then(task);
    tail = result.catch(() => undefined);
    return result;
  };
  Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
  return names;
}

describe('AuthService', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    delete (navigator as { locks?: unknown }).locks;
  });

  async function signIn(service = auth) {
    const done = firstValueFrom(service.login('tomas@ticketdesk.test', 'clave-de-prueba'));
    await tick();
    http.expectOne('/api/auth/login').flush(SESSION);
    await done;
  }

  it('login guarda usuario, rol y token', async () => {
    const done = firstValueFrom(auth.login('tomas@ticketdesk.test', 'clave-de-prueba'));
    const request = http.expectOne('/api/auth/login');
    expect(request.request.body).toEqual({
      email: 'tomas@ticketdesk.test',
      password: 'clave-de-prueba',
    });
    request.flush(SESSION);

    expect(await done).toEqual(SESSION.user);
    expect(auth.user()).toEqual(SESSION.user);
    expect(auth.role()).toBe('Tecnico');
    expect(auth.token()).toBe('token-1');
    expect(auth.isLoggedIn()).toBe(true);
  });

  it('login rechazado propaga el error y no deja sesión', async () => {
    const done = firstValueFrom(auth.login('x@y.test', 'mala'));
    http.expectOne('/api/auth/login').flush(...fail(401));

    await expect(done).rejects.toBeInstanceOf(HttpErrorResponse);
    expect(auth.isLoggedIn()).toBe(false);
  });

  it('no escribe nada en localStorage ni sessionStorage', async () => {
    await signIn();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('logout limpia la sesión recién cuando la API confirma', async () => {
    await signIn();
    const done = firstValueFrom(auth.logout());
    const request = http.expectOne('/api/auth/logout');
    expect(auth.isLoggedIn()).toBe(true);
    request.flush(null, { status: 204, statusText: 'No Content' });
    await done;
    expect(auth.token()).toBeNull();
    expect(auth.user()).toBeNull();
  });

  for (const status of [0, 429, 500]) {
    it(`logout que falla con ${status} conserva la sesión, avisa y se puede reintentar`, async () => {
      await signIn();
      const done = firstValueFrom(auth.logout());
      http.expectOne('/api/auth/logout').flush(...fail(status));

      await expect(done).rejects.toMatchObject({ status });
      expect(auth.token()).toBe('token-1');

      const retry = firstValueFrom(auth.logout());
      http.expectOne('/api/auth/logout').flush(null);
      await retry;
      expect(auth.isLoggedIn()).toBe(false);
    });
  }

  it('un refresh anterior a un logout fallido conserva el token nuevo', async () => {
    await signIn();
    const refresh = firstValueFrom(auth.refresh());
    const old = http.expectOne('/api/auth/refresh');
    const logout = firstValueFrom(auth.logout());
    http.expectOne('/api/auth/logout').flush(...fail(500));
    old.flush({ ...SESSION, accessToken: 'token-2' });

    await refresh;
    await expect(logout).rejects.toMatchObject({ status: 500 });
    expect(auth.token()).toBe('token-2');
  });

  it('con lock, un refresh en curso y un logout fallido conservan el token nuevo', async () => {
    await signIn();
    stubLocks();
    const refresh = firstValueFrom(auth.refresh());
    await tick();
    const logout = firstValueFrom(auth.logout());
    const failed = expect(logout).rejects.toMatchObject({ status: 500 });
    http.expectOne('/api/auth/refresh').flush({ ...SESSION, accessToken: 'token-2' });
    await refresh;
    await tick();
    http.expectOne('/api/auth/logout').flush(...fail(500));

    await failed;
    expect(auth.token()).toBe('token-2');
  });

  it('con lock, un refresh encolado detrás de un logout confirmado no sale', async () => {
    await signIn();
    stubLocks();
    const logout = firstValueFrom(auth.logout());
    const refresh = firstValueFrom(auth.refresh());
    await tick();
    http.expectNone('/api/auth/refresh');
    http.expectOne('/api/auth/logout').flush(null);
    await Promise.all([logout, refresh]);

    http.expectNone('/api/auth/refresh');
    expect(auth.isLoggedIn()).toBe(false);
  });

  it('sin lock, un login posterior que falla no deja la sesión vieja', async () => {
    await signIn();
    const logout = firstValueFrom(auth.logout());
    const login = firstValueFrom(auth.login('x@y.test', 'mala'));
    const failed = expect(login).rejects.toMatchObject({ status: 401 });
    http.expectOne('/api/auth/logout').flush(null);
    await logout;
    http.expectOne('/api/auth/login').flush(...fail(401));

    await failed;
    expect(auth.isLoggedIn()).toBe(false);
  });

  it('un refresh pedido mientras se sale no revive la sesión confirmada', async () => {
    await signIn();
    const logout = firstValueFrom(auth.logout());
    const out = http.expectOne('/api/auth/logout');
    const refresh = firstValueFrom(auth.refresh());
    const late = http.expectOne('/api/auth/refresh');
    out.flush(null);
    await logout;
    late.flush(SESSION);
    await refresh;

    expect(auth.isLoggedIn()).toBe(false);
  });

  it('un login pedido mientras se sale queda vigente', async () => {
    await signIn();
    const logout = firstValueFrom(auth.logout());
    const login = firstValueFrom(auth.login('x@y.test', 'clave-de-prueba'));
    http.expectOne('/api/auth/logout').flush(null);
    await logout;
    http.expectOne('/api/auth/login').flush({ ...SESSION, accessToken: 'token-2' });
    await login;

    expect(auth.token()).toBe('token-2');
  });

  it('refresh con 401 deja la sesión vacía', async () => {
    await signIn();
    const done = firstValueFrom(auth.refresh());
    http.expectOne('/api/auth/refresh').flush(...fail(401));

    await expect(done).rejects.toMatchObject({ status: 401 });
    expect(auth.isLoggedIn()).toBe(false);
  });

  for (const status of [0, 429, 500]) {
    it(`refresh con ${status} conserva la sesión y propaga el error`, async () => {
      await signIn();
      const done = firstValueFrom(auth.refresh());
      http.expectOne('/api/auth/refresh').flush(...fail(status));

      await expect(done).rejects.toMatchObject({ status });
      expect(auth.token()).toBe('token-1');
    });
  }

  it('dos refresh simultáneos hacen un solo POST, y el siguiente pide de nuevo', async () => {
    const both = Promise.all([firstValueFrom(auth.refresh()), firstValueFrom(auth.refresh())]);
    http.expectOne('/api/auth/refresh').flush(SESSION);
    await both;
    expect(auth.token()).toBe('token-1');

    const next = firstValueFrom(auth.refresh());
    http.expectOne('/api/auth/refresh').flush(SESSION);
    await next;
  });

  it('logout durante un refresh deja la sesión vacía', async () => {
    const refresh = firstValueFrom(auth.refresh());
    const logout = firstValueFrom(auth.logout());
    http.expectOne('/api/auth/logout').flush(null);
    http.expectOne('/api/auth/refresh').flush(SESSION);
    await Promise.all([refresh, logout]);
    expect(auth.isLoggedIn()).toBe(false);
  });

  for (const [name, status, body] of [
    ['con éxito', 200, { ...SESSION, accessToken: 'viejo' }],
    ['con 401', 401, null],
  ] as const) {
    it(`un refresh viejo que termina ${name} no toca la sesión del login nuevo`, async () => {
      const refresh = firstValueFrom(auth.refresh()).catch(() => undefined);
      const old = http.expectOne('/api/auth/refresh');
      await signIn();
      old.flush(body, { status, statusText: 'x' });
      await refresh;
      expect(auth.token()).toBe('token-1');
    });
  }

  it('logout durante un login deja la sesión vacía', async () => {
    const login = firstValueFrom(auth.login('x@y.test', 'clave-de-prueba'));
    const logout = firstValueFrom(auth.logout());
    http.expectOne('/api/auth/logout').flush(null);
    http.expectOne('/api/auth/login').flush(SESSION);
    await Promise.all([login, logout]);
    expect(auth.isLoggedIn()).toBe(false);
  });

  it('login usa el lock', async () => {
    const names = stubLocks();
    await signIn();
    expect(names).toEqual(['ticketdesk.auth']);
  });

  it('un refresh en cola se descarta si hubo un login', async () => {
    stubLocks();
    const other = TestBed.runInInjectionContext(() => new AuthService());
    const holder = firstValueFrom(other.refresh());
    const queued = firstValueFrom(auth.refresh());
    const next = firstValueFrom(auth.login('x@y.test', 'clave'));
    await tick();
    http.expectOne('/api/auth/refresh').flush(SESSION);
    await Promise.all([holder, queued]);
    await tick();

    http.expectNone('/api/auth/refresh');
    http.expectOne('/api/auth/login').flush(SESSION);
    await next;
  });

  it('el final de un refresh viejo no borra el pendiente nuevo', async () => {
    const old = firstValueFrom(auth.refresh());
    const oldRequest = http.expectOne('/api/auth/refresh');
    const logout = firstValueFrom(auth.logout());
    http.expectOne('/api/auth/logout').flush(null);
    await logout;
    const current = firstValueFrom(auth.refresh());
    const currentRequest = http.expectOne('/api/auth/refresh');
    oldRequest.flush(SESSION);
    await old;
    await tick();

    const shared = firstValueFrom(auth.refresh());
    http.expectNone('/api/auth/refresh');
    currentRequest.flush(SESSION);
    await Promise.all([current, shared]);
  });

  it('un refresh con otra cuenta no reemplaza la sesión, ni al insistir', async () => {
    await signIn();
    const other = { ...SESSION, accessToken: 'token-b', user: { ...SESSION.user, id: 3 } };
    for (let attempt = 0; attempt < 2; attempt++) {
      const done = firstValueFrom(auth.refresh());
      http.expectOne('/api/auth/refresh').flush(other);
      await expect(done).rejects.toMatchObject({
        status: 403,
        message: 'Se abrió otra cuenta en otra pestaña. Recargá la página.',
      });
      expect(auth.token()).toBe('token-1');
    }
  });

  for (const action of ['refresh', 'login', 'logout'] as const) {
    it(`${action} colgado se corta a los 15 s como falla de red y suelta el lock`, async () => {
      await signIn();
      stubLocks();
      vi.useFakeTimers();
      try {
        const done = firstValueFrom<unknown>(
          action === 'login' ? auth.login('x@y.test', 'clave') : auth[action](),
        );
        const failed = expect(done).rejects.toMatchObject({
          status: 0,
          message: 'No se pudo conectar con el servidor. Revisá tu conexión.',
        });
        await vi.advanceTimersByTimeAsync(0);
        const request = http.expectOne(`/api/auth/${action}`);
        await vi.advanceTimersByTimeAsync(15_000);
        await failed;

        expect(request.cancelled).toBe(true);
        // Sin respuesta no hay confirmación de nada: la sesión se conserva.
        expect(auth.token()).toBe('token-1');
        auth.logout().subscribe();
        await vi.advanceTimersByTimeAsync(0);
        http.expectOne('/api/auth/logout').flush(null);
      } finally {
        vi.useRealTimers();
      }
    });
  }

  it('con Web Locks, logout espera al refresh en curso antes de salir', async () => {
    const names = stubLocks();
    const refresh = firstValueFrom(auth.refresh());
    await tick();
    const logout = firstValueFrom(auth.logout());
    await tick();

    http.expectNone('/api/auth/logout');
    http.expectOne('/api/auth/refresh').flush(SESSION);
    await refresh;
    await tick();
    http.expectOne('/api/auth/logout').flush(null);
    await logout;

    expect(auth.isLoggedIn()).toBe(false);
    expect(names).toEqual(['ticketdesk.auth', 'ticketdesk.auth']);
  });

  it('dos pestañas no rotan la cookie a la vez', async () => {
    stubLocks();
    const other = TestBed.runInInjectionContext(() => new AuthService());
    const first = firstValueFrom(auth.refresh());
    const second = firstValueFrom(other.refresh());
    await tick();

    http.expectOne('/api/auth/refresh').flush(SESSION);
    await first;
    await tick();
    http.expectOne('/api/auth/refresh').flush(SESSION);
    await second;
  });
});

describe('arranque de la app', () => {
  async function start() {
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideHttpClientTesting()],
    });
    const status = TestBed.inject(ApplicationInitStatus);
    const request = TestBed.inject(HttpTestingController).expectOne('/api/auth/refresh');
    return { status, request, auth: TestBed.inject(AuthService) };
  }

  it('recupera la sesión con el refresh', async () => {
    const { status, request, auth } = await start();
    request.flush(SESSION);
    await status.donePromise;
    expect(auth.user()).toEqual(SESSION.user);
  });

  it('arranca igual si el refresh no responde', async () => {
    vi.useFakeTimers();
    try {
      const { status, auth } = await start();
      await vi.advanceTimersByTimeAsync(15_000);
      expect(status.done).toBe(true);
      expect(auth.isLoggedIn()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  for (const code of [401, 429, 500, 0]) {
    it(`arranca igual, sin sesión, si el refresh falla con ${code}`, async () => {
      const { status, request, auth } = await start();
      request.flush(...fail(code));
      await status.donePromise;
      expect(status.done).toBe(true);
      expect(auth.isLoggedIn()).toBe(false);
    });
  }
});
