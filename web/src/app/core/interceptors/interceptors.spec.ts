import { HttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { appConfig } from '../../app.config';
import { LoginResponse } from '../auth/auth.model';
import { AuthService } from '../auth/auth.service';
import { ApiError } from '../http/api-error';

const session = (accessToken: string, id = 2): LoginResponse => ({
  accessToken,
  expiresAt: '2026-12-24T12:00:00Z',
  user: { id, name: 'Tomás', email: 'tomas@ticketdesk.test', role: 'Tecnico', company: null },
});
const tick = () => new Promise((resolve) => setTimeout(resolve));
const fail = (status: number) => [null, { status, statusText: 'Error' }] as const;

// Con los providers reales de la app, para probar también el orden de los interceptors.
describe('interceptors', () => {
  let client: HttpClient;
  let http: HttpTestingController;
  let auth: AuthService;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideHttpClientTesting()],
    });
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    // El refresh del arranque deja la sesión iniciada.
    http.expectOne('/api/auth/refresh').flush(session('token-1'));
    await tick();
  });

  afterEach(() => http.verify());

  const get = (url: string) => firstValueFrom(client.get(url));
  const bearer = (url: string) => http.expectOne(url).request.headers.get('Authorization');

  it('agrega el token a la API propia', () => {
    client.get('/api/tickets').subscribe();
    expect(bearer('/api/tickets')).toBe('Bearer token-1');
  });

  it('no manda el token a otro origen ni a los endpoints de auth', () => {
    const urls = [
      'https://otro.test/api/tickets',
      '//otro.test/api/tickets',
      '/assets/a.json',
      '/api/auth/login',
      '/api/auth/refresh',
      '/api/auth/logout',
    ];
    for (const url of urls) {
      client.get(url).subscribe();
      expect(bearer(url)).toBeNull();
    }
  });

  it('ante 401 refresca y reintenta una vez con el token nuevo', async () => {
    const done = get('/api/tickets');
    http.expectOne('/api/tickets').flush(...fail(401));
    http.expectOne('/api/auth/refresh').flush(session('token-2'));
    await tick();

    const retry = http.expectOne('/api/tickets');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer token-2');
    retry.flush([1]);
    expect(await done).toEqual([1]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('si vuelve a fallar vacía la sesión y navega a /login con returnUrl', async () => {
    const done = get('/api/tickets');
    http.expectOne('/api/tickets').flush(...fail(401));
    http.expectOne('/api/auth/refresh').flush(session('token-2'));
    await tick();
    http.expectOne('/api/tickets').flush(...fail(401));

    await expect(done).rejects.toMatchObject({ status: 401 });
    expect(auth.isLoggedIn()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { returnUrl: '/' } });
  });

  it('varias requests con 401 a la vez hacen un solo refresh', async () => {
    const done = Promise.all([get('/api/tickets'), get('/api/systems')]);
    http.expectOne('/api/tickets').flush(...fail(401));
    http.expectOne('/api/systems').flush(...fail(401));
    http.expectOne('/api/auth/refresh').flush(session('token-2'));
    await tick();

    http.expectOne('/api/tickets').flush([]);
    http.expectOne('/api/systems').flush([]);
    await done;
  });

  it('un 401 que llega después de renovar reintenta sin refrescar de nuevo', async () => {
    const done = get('/api/tickets');
    const late = http.expectOne('/api/tickets');
    const refreshed = firstValueFrom(auth.refresh());
    http.expectOne('/api/auth/refresh').flush(session('token-2'));
    await refreshed;

    late.flush(...fail(401));
    http.expectNone('/api/auth/refresh');
    const retry = http.expectOne('/api/tickets');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer token-2');
    retry.flush([]);
    await done;
  });

  it('un 401 de un pedido anterior al logout no refresca', async () => {
    const done = get('/api/tickets');
    const late = http.expectOne('/api/tickets');
    const out = firstValueFrom(auth.logout());
    http.expectOne('/api/auth/logout').flush(null);
    await out;

    late.flush(...fail(401));
    http.expectNone('/api/auth/refresh');
    await expect(done).rejects.toMatchObject({ status: 401 });
  });

  it('tras un logout fallido la sesión sigue abierta y un pedido la renueva', async () => {
    const out = firstValueFrom(auth.logout());
    http.expectOne('/api/auth/logout').flush(...fail(500));
    await expect(out).rejects.toMatchObject({ status: 500 });
    expect(auth.isLoggedIn()).toBe(true);

    const done = get('/api/tickets');
    http.expectOne('/api/tickets').flush(...fail(401));
    http.expectOne('/api/auth/refresh').flush(session('token-2'));
    await tick();
    http.expectOne('/api/tickets').flush([]);
    await done;
    expect(auth.token()).toBe('token-2');
  });

  it('un 401 mientras se sale no revive la sesión ya cerrada', async () => {
    const out = firstValueFrom(auth.logout());
    const logout = http.expectOne('/api/auth/logout');
    const done = get('/api/tickets');
    http.expectOne('/api/tickets').flush(...fail(401));
    const refresh = http.expectOne('/api/auth/refresh');
    logout.flush(null);
    await out;
    refresh.flush(session('token-2'));

    await expect(done).rejects.toMatchObject({ status: 401 });
    http.expectNone('/api/tickets');
    expect(auth.isLoggedIn()).toBe(false);
  });

  /** En la misma pestaña: sale un usuario y entra otro. */
  async function switchUser() {
    const out = firstValueFrom(auth.logout());
    http.expectOne('/api/auth/logout').flush(null);
    await out;
    const login = firstValueFrom(auth.login('otra@ticketdesk.test', 'clave'));
    await tick();
    http.expectOne('/api/auth/login').flush(session('token-b', 3));
    await login;
  }
  const post = () => firstValueFrom(client.post('/api/tickets/1/comments', { body: 'x' }));
  const COMMENTS = '/api/tickets/1/comments';

  it('no reintenta un POST si otra pestaña cambió de cuenta, ni al insistir', async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const done = post();
      http.expectOne(COMMENTS).flush(...fail(401));
      http.expectOne('/api/auth/refresh').flush(session('token-b', 3));

      await expect(done).rejects.toMatchObject({ status: 403 });
      http.expectNone(COMMENTS);
    }
    expect(auth.token()).toBe('token-1');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('no reintenta un POST con el usuario que entró después en la misma pestaña', async () => {
    const done = post();
    const late = http.expectOne(COMMENTS);
    await switchUser();
    late.flush(...fail(401));

    await expect(done).rejects.toMatchObject({ status: 401 });
    http.expectNone(COMMENTS);
    expect(auth.token()).toBe('token-b');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('el 401 de un reintento viejo no vacía la sesión nueva', async () => {
    const done = post();
    http.expectOne(COMMENTS).flush(...fail(401));
    http.expectOne('/api/auth/refresh').flush(session('token-2'));
    await tick();
    const retry = http.expectOne(COMMENTS);
    await switchUser();
    retry.flush(...fail(401));

    await expect(done).rejects.toMatchObject({ status: 401 });
    expect(auth.token()).toBe('token-b');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('un segundo 401 lleva al login aunque el pedido saliera sin sesión', async () => {
    auth.clearSession('token-1');
    const done = get('/api/tickets');
    http.expectOne('/api/tickets').flush(...fail(401));
    http.expectOne('/api/auth/refresh').flush(session('token-2'));
    await tick();
    http.expectOne('/api/tickets').flush(...fail(401));

    await expect(done).rejects.toMatchObject({ status: 401 });
    expect(auth.isLoggedIn()).toBe(false);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('estando en /login un 401 no anida returnUrl', async () => {
    // Sin sesión, para que /login no redirija.
    auth.clearSession('token-1');
    await TestBed.inject(Router).navigateByUrl('/login?returnUrl=%2Ftickets');
    const done = get('/api/tickets');
    http.expectOne('/api/tickets').flush(...fail(401));
    http.expectOne('/api/auth/refresh').flush(...fail(401));

    await expect(done).rejects.toMatchObject({ status: 401 });
    expect(navigate).not.toHaveBeenCalled();
  });

  // La navegación queda en curso: su guard no termina nunca.
  async function startNavigation(url: string) {
    const router = TestBed.inject(Router);
    const hang = () => new Promise<boolean>(() => undefined);
    router.resetConfig([{ path: '**', children: [], canActivate: [hang] }]);
    void router.navigateByUrl(url);
    await tick();
  }

  for (const [target, calls] of [
    ['/login', []],
    ['/tickets/nuevo', [[['/login'], { queryParams: { returnUrl: '/tickets/nuevo' } }]]],
  ] as const) {
    it(`un 401 mientras se navega a ${target} mira el destino`, async () => {
      await startNavigation(target);
      const done = get('/api/tickets');
      http.expectOne('/api/tickets').flush(...fail(401));
      http.expectOne('/api/auth/refresh').flush(...fail(401));

      await expect(done).rejects.toMatchObject({ status: 401 });
      expect(navigate.mock.calls).toEqual(calls);
    });
  }

  it('si el refresh da 401 manda al login', async () => {
    const done = get('/api/tickets');
    http.expectOne('/api/tickets').flush(...fail(401));
    http.expectOne('/api/auth/refresh').flush(...fail(401));

    await expect(done).rejects.toMatchObject({ status: 401 });
    expect(auth.isLoggedIn()).toBe(false);
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  for (const status of [0, 500]) {
    it(`si el refresh falla con ${status} muestra ese error y no manda al login`, async () => {
      const done = get('/api/tickets');
      http.expectOne('/api/tickets').flush(...fail(401));
      http.expectOne('/api/auth/refresh').flush(...fail(status));

      await expect(done).rejects.toMatchObject({ status });
      expect(auth.token()).toBe('token-1');
      expect(navigate).not.toHaveBeenCalled();
    });
  }

  it('un 401 del login no navega y conserva el mensaje de la API', async () => {
    const done = firstValueFrom(auth.login('x@y.test', 'mala'));
    await tick();
    http
      .expectOne('/api/auth/login')
      .flush({ title: 'Email o contraseña incorrectos.' }, { status: 401, statusText: 'x' });

    await expect(done).rejects.toMatchObject({ message: 'Email o contraseña incorrectos.' });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('traduce el ProblemDetails de validación con sus campos', async () => {
    const done = get('/api/tickets');
    http
      .expectOne('/api/tickets')
      .flush(
        { title: 'One or more validation errors occurred.', errors: { Title: ['Muy corto.'] } },
        { status: 400, statusText: 'x' },
      );

    const error = await done.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      message: 'Revisá los datos ingresados.',
      fieldErrors: { title: ['Muy corto.'] },
    });
  });

  for (const [status, message] of [
    [0, 'No se pudo conectar con el servidor. Revisá tu conexión.'],
    [404, 'El ticket no existe.'],
    [429, 'Demasiados pedidos. Probá de nuevo en un rato.'],
    [500, 'El servidor tuvo un problema. Probá de nuevo en un rato.'],
  ] as const) {
    it(`da un mensaje en español sin detalles técnicos ante ${status}`, async () => {
      const done = get('/api/tickets/1');
      const title = status === 404 ? message : 'System.Exception';
      http
        .expectOne('/api/tickets/1')
        .flush({ title, detail: 'at Foo.Bar()' }, { status, statusText: 'x' });

      await expect(done).rejects.toMatchObject({ status, message });
    });
  }
});
