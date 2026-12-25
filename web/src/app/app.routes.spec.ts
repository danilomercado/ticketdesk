import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { defer, NEVER, of } from 'rxjs';
import { routes } from './app.routes';
import { Role, User } from './core/auth/auth.model';
import { AuthService } from './core/auth/auth.service';
import { DashboardService } from './features/admin/dashboard.service';
import { UsersService } from './features/admin/users.service';
import { TicketsService } from './features/tickets/tickets.service';

const user = (role: Role): User => ({
  id: 1,
  name: 'Ana',
  email: 'ana@ticketdesk.test',
  role,
  company: null,
});

describe('rutas', () => {
  const session = signal<User | null>(null);
  const auth = {
    user: session,
    role: () => session()?.role ?? null,
    isLoggedIn: () => session() !== null,
    logout: () => defer(() => of(session.set(null))),
  };
  const tickets = {
    list: () => NEVER,
    counts: () => NEVER,
    systems: () => NEVER,
    changes: NEVER,
    assignees: () => NEVER,
    get: () => NEVER,
    comments: () => NEVER,
  };

  async function open(url: string, role: Role | null = 'Tecnico') {
    session.set(role ? user(role) : null);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        { provide: AuthService, useValue: auth },
        { provide: TicketsService, useValue: tickets },
        { provide: DashboardService, useValue: { summary: () => NEVER } },
        { provide: UsersService, useValue: { list: () => NEVER, changes: NEVER } },
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    const el = harness.fixture.nativeElement as HTMLElement;
    const screen = () => el.querySelector('main router-outlet + *')?.tagName.toLowerCase();
    const stable = () => harness.fixture.whenStable();
    return { el, screen, harness, stable, url: () => TestBed.inject(Router).url };
  }

  for (const [url, screen, title] of [
    ['/tickets', 'app-ticket-list', 'Bandeja'],
    ['/tickets/nuevo', 'app-ticket-form', 'Nuevo ticket'],
    ['/tickets/12', 'app-ticket-detail', 'Ticket'],
    ['/tickets/12/editar', 'app-ticket-form', 'Editar ticket'],
    ['/admin/tablero', 'app-dashboard', 'Tablero'],
    ['/admin/usuarios', 'app-users', 'Usuarios'],
  ]) {
    it(`${url} abre su pantalla dentro del shell, con su título de pestaña`, async () => {
      const view = await open(url, url.startsWith('/admin') ? 'Admin' : 'Tecnico');
      expect(view.screen()).toBe(screen);
      expect(view.url()).toBe(url);
      expect(TestBed.inject(Title).getTitle()).toBe(`${title} · TicketDesk`);
    });
  }

  for (const url of [
    '/no/existe',
    '/tickets/0',
    '/tickets/-1',
    '/tickets/1.5',
    '/tickets/abc',
    '/tickets/9999999999',
    '/tickets/abc/editar',
    '/tickets/12/otra',
  ]) {
    it(`${url} muestra el 404 dentro del shell`, async () => {
      const { el, screen } = await open(url);
      expect(screen()).toBe('app-not-found');
      expect(el.querySelectorAll('.side')).toHaveLength(1);
      expect(el.querySelector('main h1')?.textContent).toBe('No encontramos esta página');
      expect(el.querySelector('main .empty p')?.textContent).toBe(
        'Puede que el enlace esté mal o que ya no exista.',
      );
      const back = el.querySelector('main .empty a');
      expect(back?.textContent?.trim()).toBe('Volver a la bandeja');
      expect(back?.getAttribute('href')).toBe('/tickets');
      expect(TestBed.inject(Title).getTitle()).toBe('Página no encontrada · TicketDesk');
    });
  }

  it('para el Cliente, el listado es "Mis tickets" en la pestaña y en los botones', async () => {
    const view = await open('/tickets', 'Cliente');
    expect(TestBed.inject(Title).getTitle()).toBe('Mis tickets · TicketDesk');
    await view.harness.navigateByUrl('/no/existe');
    expect(view.el.querySelector('main .empty a')?.textContent).toBe('Volver a mis tickets');
  });

  for (const url of ['/tickets?view=mine', '/tickets/12/editar', '/admin/usuarios', '/no/existe']) {
    it(`sin sesión, ${url} va al login y recuerda el destino`, async () => {
      const view = await open(url, null);
      expect(view.screen()).toBeUndefined();
      expect(view.el.querySelector('app-login')).not.toBeNull();
      expect(view.url()).toBe(`/login?returnUrl=${encodeURIComponent(url)}`);
    });
  }

  it('/tickets/nuevo?id=12 sigue siendo un alta', async () => {
    const view = await open('/tickets/nuevo?id=12');
    expect(view.el.querySelector('h1')?.textContent).toBe('Nuevo ticket');
  });

  it('si la sesión se pierde, pasar a otra pantalla del shell lleva al login', async () => {
    const view = await open('/tickets');
    session.set(null);
    await view.harness.navigateByUrl('/tickets/nuevo');
    expect(view.url()).toBe('/login?returnUrl=%2Ftickets%2Fnuevo');
  });

  for (const role of ['Cliente', 'Tecnico'] as const) {
    for (const url of ['/admin/tablero', '/admin/usuarios']) {
      it(`${role} en ${url} vuelve a /tickets`, async () => {
        const view = await open(url, role);
        expect(view.url()).toBe('/tickets');
        expect(view.screen()).toBe('app-ticket-list');
      });
    }
  }

  for (const [role, home] of [
    ['Cliente', '/tickets'],
    ['Tecnico', '/tickets'],
    ['Admin', '/admin/tablero'],
    [null, '/login'],
  ] as const) {
    it(`"/" con ${role ?? 'nadie'} va a ${home}`, async () => {
      expect((await open('/', role)).url()).toBe(home);
    });
  }

  for (const [url, role, target] of [
    ['/login', 'Cliente', '/tickets'],
    ['/login', 'Admin', '/admin/tablero'],
    ['/login?returnUrl=%2Ftickets%2F12', 'Admin', '/tickets/12'],
    ['/login?returnUrl=%2F%2Fevil.com', 'Admin', '/admin/tablero'],
    ['/login?returnUrl=%2Flogin', 'Tecnico', '/tickets'],
    ['/login?returnUrl=%2Fadmin%2Fusuarios', 'Tecnico', '/tickets'],
  ] as const) {
    it(`${url} con la sesión de ${role} sigue a ${target}`, async () => {
      expect((await open(url, role)).url()).toBe(target);
    });
  }

  it('"Salir" termina en /login sin returnUrl', async () => {
    const view = await open('/tickets?view=mine');
    view.el.querySelector<HTMLElement>('.me > button')!.click();
    await view.stable();
    expect(view.url()).toBe('/login');
  });
});
