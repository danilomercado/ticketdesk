import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, Routes } from '@angular/router';
import { App } from './app';
import { appConfig } from './app.config';
import { routes } from './app.routes';
import { ASSIGN_LOCATION } from './features/load-error.component';

// Con los providers reales de la app: su router, su manejo de errores y sus interceptors.
const session = {
  accessToken: 'token-1',
  expiresAt: '2026-12-24T12:00:00Z',
  user: { id: 1, name: 'Ana', email: 'ana@ticketdesk.test', role: 'Tecnico', company: null },
};

@Component({ template: '<input /><a href="#x">link</a>' })
class Screen {}

const fails = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
const route = (path: string) => routes.find((r) => r.path === path)!;
// Un shell de mentira: solo lo que importa para el foco.
@Component({
  template: '<a id="side" href="#x">barra</a><main id="main" tabindex="-1"></main>',
})
class Frame {}

describe('navegación de la app', () => {
  const assigned: string[] = [];
  let fixture: ComponentFixture<App>;
  let http: HttpTestingController;
  let router: Router;

  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      await new Promise((resolve) => setTimeout(resolve));
      TestBed.tick();
    }
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const go = async (url: string) => {
    void router.navigateByUrl(url);
    await settle();
  };

  async function start(logged: boolean, config?: Routes) {
    TestBed.configureTestingModule({
      providers: [
        ...appConfig.providers,
        provideHttpClientTesting(),
        { provide: ASSIGN_LOCATION, useValue: (url: string) => assigned.push(url) },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    const refresh = http.expectOne('/api/auth/refresh');
    if (logged) refresh.flush(session);
    else refresh.flush(null, { status: 401, statusText: 'x' });
    await settle();
    if (config) router.resetConfig(config);
    fixture = TestBed.createComponent(App);
    document.body.appendChild(el());
  }

  beforeEach(() => (assigned.length = 0));
  afterEach(() => el().remove());

  const broken: Routes = [
    route('login'),
    route('error-de-carga'),
    { path: 'tickets', loadComponent: fails },
    { path: 'inicio', component: Screen },
  ];

  const expectError = () => {
    // La alerta va dentro de <main>, que conserva su rol de región principal.
    expect(el().querySelector('main')?.getAttribute('role')).toBeNull();
    expect(el().querySelector('main > [role="alert"]')).not.toBeNull();
    expect(el().querySelector('[role="alert"] h1')?.textContent).toBe(
      'No pudimos cargar la pantalla',
    );
    expect(el().querySelector('[role="alert"] span')?.textContent).toBe(
      'Revisá tu conexión y volvé a intentar.',
    );
  };
  const retry = () => el().querySelector<HTMLButtonElement>('app-load-error button')!.click();

  it('el detalle recibe el id de la URL', async () => {
    await start(true);
    await go('/tickets/12');
    // El componente es perezoso y el pedido sale recién cuando llega.
    await vi.waitFor(() => {
      TestBed.tick();
      http.expectOne('/api/tickets/12');
    });
    http.expectOne('/api/tickets/12/comments');
  });

  it('una pantalla que no se descarga avisa, y "Reintentar" carga lo pedido', async () => {
    await start(true, broken);
    await go('/tickets?view=mine');
    expectError();
    retry();
    expect(assigned).toEqual(['/tickets?view=mine']);
  });

  it('después del login, "Ingresar" no queda girando', async () => {
    await start(false, broken);
    await go('/login');
    for (const [id, value] of [
      ['#l-e', 'ana@ticketdesk.test'],
      ['#l-p', 'clave-de-prueba'],
    ]) {
      const input = el().querySelector<HTMLInputElement>(id)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    el().querySelector<HTMLButtonElement>('.submit')!.click();
    await settle();
    http.expectOne('/api/auth/login').flush(session);
    await settle();

    expect(el().querySelector('app-login')).toBeNull();
    expectError();
  });

  it('una URL que no se puede resolver avisa, y "Reintentar" va al inicio', async () => {
    await start(true);
    await go('/tickets(aux:x)');
    expectError();
    retry();
    expect(assigned).toEqual(['/']);
  });

  it('"Reintentar" no sigue una URL externa', async () => {
    await start(true);
    await go('/error-de-carga?url=%2F%2Fevil.com');
    retry();
    expect(assigned).toEqual(['/']);
  });

  const framed: Routes = [
    { path: 'a', component: Frame },
    { path: 'b', loadComponent: () => Promise.resolve(Frame) },
  ];
  const main = () => document.getElementById('main')!;

  it('la primera carga no mueve el foco; los query params solos tampoco', async () => {
    await start(true, framed);
    await go('/a');
    expect(document.activeElement).toBe(document.body);
    await go('/a?view=mine');
    expect(document.activeElement).toBe(document.body);
  });

  it('al cambiar de pantalla, también perezosa, el foco caído en body pasa a #main', async () => {
    await start(true, framed);
    await go('/a');
    await go('/b');
    expect(document.activeElement).toBe(main());
  });

  it('no le saca el foco a lo que lo conserva', async () => {
    await start(true, [
      { path: 'a', component: Screen },
      { path: 'b', component: Screen },
    ]);
    await go('/a');
    const outside = document.body.appendChild(document.createElement('input'));
    const screen = document.body.appendChild(document.createElement('main'));
    screen.id = 'main';
    screen.tabIndex = -1;
    outside.focus();
    await go('/b');
    expect(document.activeElement).toBe(outside);
    outside.remove();
    screen.remove();
  });
});
