import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, Subject, throwError } from 'rxjs';
import { routes } from '../../app.routes';
import { SystemItem, TicketCounts } from '../../features/tickets/ticket.model';
import { TicketsService } from '../../features/tickets/tickets.service';
import { Role, User } from '../auth/auth.model';
import { AuthService } from '../auth/auth.service';
import { ShellComponent } from './shell.component';

const BANDEJA = [
  'Activos del equipo, 11',
  'Asignados a mí, 5',
  'Sin asignar, 3',
  'Vencidos, 3',
  'Esperando al cliente, 2',
  'Resueltos, 2',
];
const SISTEMAS = [
  'Facturación, 3',
  'Legajos, 2',
  'Stock y depósitos, 3',
  'Portal de clientes, 1',
  'Tesorería, 0',
];

const CASES: { role: Role; side: string[]; tabs: string[] }[] = [
  {
    role: 'Cliente',
    side: ['Abiertos, 3', 'Esperan mi respuesta, 1', 'Resueltos, 4'],
    tabs: ['Mis tickets', 'Nuevo'],
  },
  { role: 'Tecnico', side: [...BANDEJA, ...SISTEMAS], tabs: ['Bandeja', 'Nuevo'] },
  {
    role: 'Admin',
    side: [...BANDEJA, ...SISTEMAS, 'Tablero', 'Usuarios'],
    tabs: ['Bandeja', 'Nuevo', 'Tablero', 'Usuarios'],
  },
];

const SYSTEMS: SystemItem[] = [
  { id: 1, code: 'FACT', name: 'Facturación' },
  { id: 2, code: 'RRHH', name: 'Legajos' },
  { id: 3, code: 'STK', name: 'Stock y depósitos' },
  { id: 4, code: 'PORT', name: 'Portal de clientes' },
  { id: 5, code: 'TES', name: 'Tesorería' },
];
const COUNTS: TicketCounts = {
  active: 11,
  mine: 5,
  unassigned: 3,
  overdue: 3,
  waiting: 2,
  resolved: 2,
  // Tesorería no viene: no tiene tickets.
  systems: [3, 2, 3, 1].map((count, i) => ({ systemId: i + 1, count })),
};
const CLIENT_COUNTS: TicketCounts = { ...COUNTS, active: 3, waiting: 1, resolved: 4, systems: [] };

@Component({ template: '' })
class Blank {}

const user = (role: Role): User => ({
  id: 1,
  name: 'Ana María Paz',
  email: 'ana@ticketdesk.test',
  role,
  company: null,
});

describe('ShellComponent', () => {
  const session = signal<User | null>(null);
  let logout: Subject<void>;
  const auth = {
    user: session,
    role: () => session()?.role ?? null,
    isLoggedIn: () => session() !== null,
    logout: vi.fn(() => (logout = new Subject<void>())),
  };

  const tickets = {
    counts: vi.fn(() => of(session()?.role === 'Cliente' ? CLIENT_COUNTS : COUNTS)),
    systems: vi.fn(() => of(SYSTEMS)),
    list: () => new Subject<never>(),
    changes: new Subject<void>(),
  };

  // El shell se crea a mano: con las rutas reales su outlet montaría un segundo shell adentro.
  beforeEach(() => {
    auth.logout.mockClear();
    tickets.counts.mockReset();
    tickets.counts.mockImplementation(() =>
      of(session()?.role === 'Cliente' ? CLIENT_COUNTS : COUNTS),
    );
    tickets.systems.mockReset();
    tickets.systems.mockImplementation(() => of(SYSTEMS));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        { provide: AuthService, useValue: auth },
        { provide: TicketsService, useValue: tickets },
      ],
    });
  });

  async function render(role: Role | null = 'Tecnico') {
    session.set(role ? user(role) : null);
    const fixture = TestBed.createComponent(ShellComponent);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const all = (selector: string) => Array.from(el.querySelectorAll<HTMLElement>(selector));
    const get = (selector: string) => el.querySelector<HTMLElement>(selector)!;
    const stable = () => fixture.whenStable();
    const go = async (url: string) => {
      await TestBed.inject(Router).navigateByUrl(url);
      await fixture.whenStable();
    };
    return { el, all, get, go, stable };
  }

  const names = (links: HTMLElement[]) => links.map((a) => a.getAttribute('aria-label'));
  const texts = (links: HTMLElement[]) => links.map((a) => a.textContent?.trim());

  for (const { role, side, tabs } of CASES) {
    it(`${role}: muestra sus links laterales y pestañas, en orden`, async () => {
      const { all } = await render(role);
      expect(names(all('.side .group a'))).toEqual(side);
      expect(texts(all('.tabbar a'))).toEqual(tabs);
    });
  }

  it('usa las dos primeras letras del código y marca "Vencidos" solo si hay', async () => {
    const { all, go } = await render();
    expect(texts(all('.side .code'))).toEqual(['FA', 'RR', 'ST', 'PO', 'TE']);
    expect(texts(all('.side .n.hot'))).toEqual(['3']);

    tickets.counts.mockImplementation(() => of({ ...COUNTS, overdue: 0 }));
    await go('/tickets?view=mine');
    expect(all('.side .n.hot')).toEqual([]);
  });

  it('vuelve a pedir cantidades y sistemas al cambiar de vista', async () => {
    const { all, go } = await render();
    expect(tickets.counts).toHaveBeenCalledTimes(1);

    tickets.counts.mockImplementation(() => of({ ...COUNTS, active: 12 }));
    await go('/tickets?view=mine');
    expect(tickets.counts).toHaveBeenCalledTimes(2);
    expect(tickets.systems).toHaveBeenCalledTimes(2);
    expect(names(all('.side .group a'))[0]).toBe('Activos del equipo, 12');
  });

  it('solo vuelve a pedir si cambia la ruta, la vista o el sistema', async () => {
    const { go } = await render();
    await go('/tickets');
    const before = tickets.counts.mock.calls.length;

    for (const params of [
      'q=a',
      'q=ab',
      'status=todos',
      'priority=Alta',
      'sort=newest',
      'page=2',
    ]) {
      await go(`/tickets?${params}`);
    }
    expect(tickets.counts).toHaveBeenCalledTimes(before);
    expect(tickets.systems).toHaveBeenCalledTimes(before);

    await go('/tickets?systemId=2&q=a');
    await go('/tickets?view=mine&systemId=2&q=a');
    await go('/tickets/12?view=mine&systemId=2&q=a');
    expect(tickets.counts).toHaveBeenCalledTimes(before + 3);
  });

  it('creado durante una navegación pide las cantidades una sola vez', async () => {
    TestBed.resetTestingModule().configureTestingModule({
      providers: [
        provideRouter([{ path: 'tickets', component: ShellComponent }]),
        { provide: AuthService, useValue: auth },
        { provide: TicketsService, useValue: tickets },
      ],
    });
    session.set(user('Tecnico'));
    const harness = await RouterTestingHarness.create('/tickets');
    await harness.fixture.whenStable();
    expect(tickets.counts).toHaveBeenCalledTimes(1);
  });

  it('una respuesta vieja de cantidades que llega tarde no pisa a la nueva', async () => {
    const old = new Subject<TicketCounts>();
    const recent = new Subject<TicketCounts>();
    tickets.counts.mockImplementationOnce(() => old).mockImplementationOnce(() => recent);
    const { all, go, stable } = await render();
    await go('/tickets?view=mine');

    recent.next({ ...COUNTS, active: 20 });
    recent.complete();
    old.next({ ...COUNTS, active: 99 });
    old.complete();
    await stable();
    expect(names(all('.side .group a'))[0]).toBe('Activos del equipo, 20');
  });

  it('tras un cambio en un ticket vuelve a pedir las cantidades', async () => {
    const { all, stable } = await render();
    tickets.counts.mockImplementation(() => of({ ...COUNTS, active: 12 }));
    tickets.changes.next();
    await stable();
    expect(names(all('.side .group a'))[0]).toBe('Activos del equipo, 12');
  });

  it('el Cliente no pide sistemas', async () => {
    await render('Cliente');
    expect(tickets.systems).not.toHaveBeenCalled();
  });

  it('si fallan las cantidades, vistas y sistemas quedan sin número y sin alerta', async () => {
    tickets.counts.mockImplementation(() => throwError(() => new Error('caída')));
    const { all } = await render();
    const labels = [...BANDEJA, ...SISTEMAS].map((name) => name.split(',')[0]);
    expect(names(all('.side .group a'))).toEqual(labels);
    expect(all('.side .n, [role="alert"]')).toEqual([]);
  });

  it('si fallan los sistemas, quedan las vistas con sus cantidades', async () => {
    tickets.systems.mockImplementation(() => throwError(() => new Error('caída')));
    const { all } = await render();
    expect(names(all('.side .group a'))).toEqual(BANDEJA);
    expect(all('[role="alert"]')).toEqual([]);
  });

  it('las cantidades de la cuenta anterior no se ven con la nueva', async () => {
    const { all, stable } = await render();
    const late = new Subject<TicketCounts>();
    tickets.counts.mockImplementation(() => late);

    session.set({ ...user('Tecnico'), id: 2 });
    TestBed.tick();
    expect(all('.side .n')).toEqual([]);
    expect(names(all('.side .group a'))).not.toContain('Activos del equipo, 11');

    late.next({ ...COUNTS, active: 1 });
    late.complete();
    await stable();
    expect(names(all('.side .group a'))[0]).toBe('Activos del equipo, 1');
  });

  it('arma los destinos con los query params de la API', async () => {
    const { all } = await render('Admin');
    expect(all('.side a').map((a) => a.getAttribute('href'))).toEqual([
      '/tickets/nuevo',
      '/tickets',
      '/tickets?view=mine',
      '/tickets?view=unassigned',
      '/tickets?view=overdue',
      '/tickets?view=waiting',
      '/tickets?view=resolved',
      ...[1, 2, 3, 4, 5].map((id) => `/tickets?systemId=${id}`),
      '/admin/tablero',
      '/admin/usuarios',
    ]);
  });

  it('marca un solo link lateral según la URL', async () => {
    const { all, go } = await render('Admin');
    const current = () => names(all('.side [aria-current="page"]'));

    await go('/tickets');
    expect(current()).toEqual(['Activos del equipo, 11']);
    await go('/tickets?view=overdue');
    expect(current()).toEqual(['Vencidos, 3']);
    await go('/tickets?systemId=3');
    expect(current()).toEqual(['Stock y depósitos, 3']);
    await go('/admin/usuarios');
    expect(current()).toEqual(['Usuarios']);
    await go('/tickets?view=nada');
    expect(current()).toEqual(['Activos del equipo, 11']);
    await go('/nada');
    expect(current()).toEqual([]);
  });

  for (const [url, side, tab] of [
    ['/tickets?view=overdue&page=2&sel=7', 'Vencidos, 3', 'Bandeja'],
    ['/tickets?systemId=3&q=x', 'Stock y depósitos, 3', 'Bandeja'],
    ['/tickets?view=resolved&systemId=3', 'Resueltos, 2', 'Bandeja'],
    ['/tickets?view=overdue&systemId=3&priority=Alta', 'Vencidos, 3', 'Bandeja'],
    ['/tickets?systemId=3&status=todos&page=2', 'Stock y depósitos, 3', 'Bandeja'],
    ['/tickets/1287', 'Activos del equipo, 11', 'Bandeja'],
    ['/tickets/1287?view=mine', 'Asignados a mí, 5', 'Bandeja'],
    ['/tickets/1287/editar', 'Activos del equipo, 11', 'Bandeja'],
    ['/tickets/nuevo', undefined, 'Nuevo'],
    ['/tickets/abc', undefined, undefined],
    ['/tickets/12/otra', undefined, undefined],
  ] as const) {
    it(`${url}: marca un solo link por navegación`, async () => {
      const { all, go } = await render();
      await go(url);
      const sideExpected = side ? [side] : [];
      expect(names(all('.side [aria-current="page"]'))).toEqual(sideExpected);
      expect(names(all('.topbar .panel [aria-current="page"]'))).toEqual(sideExpected);
      expect(texts(all('.tabbar [aria-current="page"]'))).toEqual(tab ? [tab] : []);
    });
  }

  it('un Cliente que filtra por sistema sigue viendo marcada su vista', async () => {
    const { all, go } = await render('Cliente');
    await go('/tickets?systemId=3');
    expect(names(all('.side [aria-current="page"]'))).toEqual(['Abiertos, 3']);
  });

  it('un Cliente en una vista que no tiene marca "Abiertos"', async () => {
    const { all, go } = await render('Cliente');
    await go('/tickets?view=overdue');
    expect(names(all('.side [aria-current="page"]'))).toEqual(['Abiertos, 3']);
  });

  it('deja Bandeja activa con cualquier query param y no en otras rutas', async () => {
    const { all, go } = await render();
    const current = () => texts(all('.tabbar [aria-current="page"]'));

    await go('/tickets?view=mine');
    expect(current()).toEqual(['Bandeja']);
    await go('/tickets?systemId=2');
    expect(current()).toEqual(['Bandeja']);
    await go('/tickets/nuevo');
    expect(current()).toEqual(['Nuevo']);
  });

  it('da nombre a las dos navegaciones y a los botones de ícono', async () => {
    const { all } = await render();
    expect(names(all('nav'))).toEqual(['Navegación', 'Navegación móvil']);
    expect(names(all('.side .new, .me > button'))).toEqual(['Nuevo ticket', 'Salir']);
  });

  it('"Ir al contenido" mueve el foco a main sin cambiar la URL', async () => {
    const { el, go } = await render();
    await go('/tickets?view=mine');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });

    el.querySelector('.skip')!.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(el.querySelector('main'));
    expect(TestBed.inject(Router).url).toBe('/tickets?view=mine');
  });

  for (const [role, label] of [
    ['Cliente', 'Cliente'],
    ['Tecnico', 'Técnico'],
    ['Admin', 'Admin'],
  ] as const) {
    it(`${role}: nombre, iniciales y rol salen de la sesión`, async () => {
      const { get, all } = await render(role);
      expect(get('.me > .av').textContent).toBe('AP');
      expect(get('.me > div').textContent).toContain('Ana María Paz');
      expect(get('.me > div small').textContent).toBe(label);
      expect(all('.trigger').map((b) => b.getAttribute('aria-label'))).toEqual([
        'Cuenta de Ana María Paz',
        'Cuenta de Ana María Paz',
      ]);
    });
  }

  it('el menú del celular lleva las mismas vistas que la barra lateral; el de al lado, no', async () => {
    const { all } = await render('Admin');
    expect(names(all('.topbar .panel .group a'))).toEqual(names(all('.side > .group a')));
    expect(all('.me .panel a')).toEqual([]);
  });

  it('sin sesión no muestra vistas ni cuenta', async () => {
    const { all } = await render(null);
    expect(all('.group, .me, app-account-menu, .tabbar')).toEqual([]);
    expect(tickets.counts).not.toHaveBeenCalled();
    expect(tickets.systems).not.toHaveBeenCalled();
    expect(all('.side .new')).toHaveLength(1);
  });

  for (const selector of ['.me > button', '.me .panel .btn', '.topbar .panel .btn']) {
    it(`"Salir" (${selector}) cierra la sesión y navega a /login`, async () => {
      const { get, stable } = await render();
      const button = get(selector) as HTMLButtonElement;

      button.click();
      await stable();
      expect(button.disabled).toBe(true);
      expect(TestBed.inject(Router).url).not.toBe('/login');

      logout.next();
      logout.complete();
      await stable();
      expect(auth.logout).toHaveBeenCalledTimes(1);
      expect(TestBed.inject(Router).url).toBe('/login');
    });
  }

  it('si "Salir" falla avisa, no navega y deja reintentar', async () => {
    const { get, go, stable } = await render();
    await go('/tickets');
    get('.me > button').click();
    logout.error(new Error('caída'));
    await stable();

    const alert = get('[role="alert"]');
    expect(alert.textContent).toContain('No se pudo cerrar la sesión.');
    expect((get('.me > button') as HTMLButtonElement).disabled).toBe(false);
    expect(TestBed.inject(Router).url).toBe('/tickets');

    alert.querySelector('button')!.click();
    await stable();
    logout.next();
    await stable();
    expect(auth.logout).toHaveBeenCalledTimes(2);
    expect(TestBed.inject(Router).url).toBe('/login');
  });

  async function failLogout() {
    const view = await render();
    await view.go('/tickets');
    // En el documento, para poder comprobar el foco.
    document.body.appendChild(view.el);
    view.get('.me > button').click();
    logout.error(new Error('caída'));
    await view.stable();
    return { ...view, retry: () => view.get('[role="alert"] button') as HTMLButtonElement };
  }

  it('al fallar enfoca "Reintentar", que conserva el aviso y el foco mientras reintenta', async () => {
    const { el, get, retry, stable } = await failLogout();
    const alert = get('[role="alert"]');
    const message = alert.querySelector('span');
    const button = retry();
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-disabled')).toBe('false');

    button.click();
    await stable();
    expect(get('[role="alert"]')).toBe(alert);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);

    // aria-disabled no frena el clic: lo frena la guarda.
    button.click();
    expect(auth.logout).toHaveBeenCalledTimes(2);

    button.blur();
    logout.error(new Error('caída'));
    await stable();
    expect(get('[role="alert"]')).toBe(alert);
    expect(alert.querySelector('span')).not.toBe(message);
    expect(button.getAttribute('aria-disabled')).toBe('false');
    expect(document.activeElement).toBe(button);
    el.remove();
  });

  it('oculta el aviso al navegar a otra pantalla', async () => {
    const { el, all, go } = await failLogout();
    await go('/tickets?view=mine');
    expect(all('[role="alert"]')).toEqual([]);
    el.remove();
  });

  it('una ruta inexistente queda dentro de un único shell', async () => {
    TestBed.resetTestingModule().configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: AuthService, useValue: auth },
        { provide: TicketsService, useValue: tickets },
      ],
    });
    const harness = await RouterTestingHarness.create('/ruta/que/no/existe');
    await harness.fixture.whenStable();
    const el = harness.fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.side')).toHaveLength(1);
  });
});
