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

  it('logout limpia la sesión', async () => {
    await signIn();
    const done = firstValueFrom(auth.logout());
    expect(auth.isLoggedIn()).toBe(false);
    http.expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await done;
    expect(auth.token()).toBeNull();
  });

  it('logout con la API caída vacía la sesión y avisa el error', async () => {
    await signIn();
    const done = firstValueFrom(auth.logout());
    http.expectOne('/api/auth/logout').flush(...fail(500));

    await expect(done).rejects.toMatchObject({ status: 500 });
    expect(auth.isLoggedIn()).toBe(false);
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
