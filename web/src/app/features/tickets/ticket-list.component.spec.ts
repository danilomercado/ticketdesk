import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ReplaySubject, Subject } from 'rxjs';
import { routes } from '../../app.routes';
import { Role } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/http/api-error';
import { TicketListQuery } from '../../shared/ticket-views';
import { TicketListComponent } from './ticket-list.component';
import { SystemItem, TicketListItem, TicketListResponse } from './ticket.model';
import { TicketsService } from './tickets.service';

const item = (id: number): TicketListItem => ({
  id,
  title: `Ticket ${id}`,
  status: 'Abierto',
  priority: 'Media',
  systemCode: 'STK',
  systemName: 'Stock y depósitos',
  company: null,
  createdByName: 'Marta Ríos',
  assignedToId: null,
  assignedToName: null,
  createdAt: '2026-01-05T12:00:00Z',
  updatedAt: '2026-01-05T12:00:00Z',
  lastReplyAt: null,
  waitingMinutes: 10,
  slaMinutes: 1440,
});
const response = (ids: number[], total = ids.length, page = 1): TicketListResponse => ({
  items: ids.map(item),
  page,
  pageSize: 25,
  total,
});

const ACTIVE = ['Abierto', 'EnProgreso', 'EnEspera'];

@Component({ template: '' })
class Blank {}

describe('TicketListComponent', () => {
  const role = signal<Role>('Tecnico');
  let calls: { query: TicketListQuery; reply: Subject<TicketListResponse> }[];
  let systems: Subject<SystemItem[]>;
  const tickets = {
    list: (query: TicketListQuery) => {
      const reply = new Subject<TicketListResponse>();
      calls.push({ query, reply });
      return reply;
    },
    systems: () => (systems = new Subject<SystemItem[]>()),
    counts: () => new Subject(),
    changes: new Subject<void>(),
    assignees: () => new Subject(),
  };

  beforeEach(() => {
    calls = [];
    role.set('Tecnico');
  });

  const providers = () => [
    { provide: TicketsService, useValue: tickets },
    { provide: AuthService, useValue: { role, user: () => null, isLoggedIn: () => true } },
  ];

  async function render(url = '/tickets') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'tickets', component: TicketListComponent },
          { path: 'tickets/:id', component: Blank },
        ]),
        ...providers(),
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    const el = harness.routeNativeElement!;
    const stable = () => harness.fixture.whenStable();
    const last = () => calls[calls.length - 1];
    const answer = async (data: TicketListResponse, call = last()) => {
      call.reply.next(data);
      await stable();
    };
    const fail = async (error: unknown) => {
      last().reply.error(error);
      await stable();
    };
    const go = async (to: string) => {
      await harness.navigateByUrl(to);
      await stable();
    };
    const get = (selector: string) => el.querySelector<HTMLElement>(selector);
    const text = (selector: string) => get(selector)?.textContent?.trim();
    const ids = () => Array.from(el.querySelectorAll('app-ticket-row .id'), (n) => n.textContent);
    const chips = () => Array.from(el.querySelectorAll('.chip b'), (n) => n.textContent);
    await stable();
    return { el, get, text, ids, chips, answer, fail, go, stable, last };
  }

  it('muestra el esqueleto mientras carga, sin filas, cantidad ni rango', async () => {
    const { el, get, text, ids, answer } = await render();
    expect(get('[aria-busy="true"] .sr-only')?.textContent).toBe('Cargando tickets');
    expect(el.querySelectorAll('.skel-row')).toHaveLength(4);
    expect(ids()).toEqual([]);
    expect(text('.count')).toBe('');
    expect(text('.pager .num')).toBe('');

    await answer(response([3, 1, 2]));
    expect(el.querySelectorAll('.skel-row, [aria-busy]')).toHaveLength(0);
    expect(ids()).toEqual(['#3', '#1', '#2']);
    expect(text('.count')).toBe('3 tickets');
    expect(text('.pager .num')).toBe('1–3 de 3');
  });

  it('cantidad y rango salen de total, page y pageSize, con singular', async () => {
    const { text, answer, go } = await render();
    await answer(response([1, 2], 40, 2));
    expect(text('.count')).toBe('40 tickets');
    expect(text('.pager .num')).toBe('26–40 de 40');

    await go('/tickets?view=mine');
    await answer(response([1]));
    expect(text('.count')).toBe('1 ticket');
    expect(text('.pager .num')).toBe('1–1 de 1');
  });

  it('cambiar de página actualiza el rango mostrado', async () => {
    const { get, text, answer, stable } = await render();
    await answer(response([1], 42));
    expect(text('.pager .num')).toBe('1–25 de 42');

    get('[aria-label="Página siguiente"]')!.click();
    await stable();
    await answer(response([26], 42, 2));
    expect(text('.pager .num')).toBe('26–42 de 42');
  });

  for (const [url, query, title, chip] of [
    ['/tickets', { status: ACTIVE }, 'Activos del equipo', 'activos'],
    ['/tickets?view=mine', { view: 'mine', status: ACTIVE }, 'Asignados a mí', 'activos'],
    ['/tickets?view=unassigned', { view: 'unassigned' }, 'Sin asignar', 'activos'],
    ['/tickets?view=overdue', { view: 'overdue' }, 'Vencidos', 'activos'],
    ['/tickets?view=waiting', { view: 'waiting' }, 'Esperando al cliente', 'en espera'],
    ['/tickets?view=resolved', { view: 'resolved' }, 'Resueltos', 'resueltos'],
    ['/tickets?view=nada&systemId=x', { status: ACTIVE }, 'Activos del equipo', 'activos'],
    ['/tickets?view=toString&systemId=0', { status: ACTIVE }, 'Activos del equipo', 'activos'],
  ] as const) {
    it(`${url}: pide, titula y marca el chip según la vista`, async () => {
      const { text, chips } = await render(url);
      expect(calls.map((c) => c.query)).toEqual([{ ...query, pageSize: 25 }]);
      expect(text('h1')).toBe(title);
      expect(chips()).toEqual([chip, 'todas', 'todos']);
    });
  }

  it('vista y sistema se combinan: titula la vista y el chip nombra el sistema', async () => {
    const { text, chips, stable } = await render('/tickets?view=overdue&systemId=2');
    expect(calls[0].query).toEqual({ view: 'overdue', systemId: 2, pageSize: 25 });
    systems.next([{ id: 2, code: 'RRHH', name: 'Legajos' }]);
    await stable();
    expect(text('h1')).toBe('Vencidos');
    expect(chips()).toEqual(['activos', 'todas', 'Legajos']);
  });

  it('pide lo que dice la URL, así que F5 y un link compartido dan lo mismo', async () => {
    await render('/tickets?status=Cerrado&priority=Alta&q=%23%26&sort=newest&page=3');
    expect(calls.map((c) => c.query)).toEqual([
      { status: ['Cerrado'], priority: 'Alta', q: '#&', sort: 'newest', page: 3, pageSize: 25 },
    ]);
  });

  it('"siguiente" y "anterior" suman al historial y conservan los filtros', async () => {
    const { get, text, answer, stable } = await render('/tickets?view=mine&priority=Alta');
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    await answer(response([1], 60));

    get('[aria-label="Página siguiente"]')!.click();
    await stable();
    expect(router.url).toBe('/tickets?view=mine&priority=Alta&page=2');
    expect(navigate.mock.lastCall?.[1]?.replaceUrl).toBe(false);
    expect(calls[1].query.page).toBe(2);

    await answer(response([26], 60, 2));
    expect(text('.pager .num')).toBe('26–50 de 60');
    get('[aria-label="Página anterior"]')!.click();
    await stable();
    // La primera página no se escribe.
    expect(router.url).toBe('/tickets?view=mine&priority=Alta');
  });

  it('el botón de página conserva el foco al cargar y al llegar al final', async () => {
    const { el, get, answer, stable } = await render();
    document.body.appendChild(el);
    await answer(response([1], 26));
    const next = get('[aria-label="Página siguiente"]')!;
    next.focus();
    next.click();
    await stable();
    expect(document.activeElement).toBe(next);
    await answer(response([26], 26, 2));
    expect(document.activeElement).toBe(next);
    expect(next.getAttribute('aria-disabled')).toBe('true');
    el.remove();
  });

  for (const [url, total, target] of [
    ['/tickets?view=mine&page=9', 30, '/tickets?view=mine&page=2'],
    ['/tickets?view=mine&page=9', 10, '/tickets?view=mine'],
    ['/tickets?view=mine&page=2', 0, '/tickets?view=mine'],
    // El elegido se conserva al corregir la página.
    ['/tickets?view=mine&page=9&sel=2', 30, '/tickets?view=mine&page=2&sel=2'],
    ['/tickets?view=mine&page=9&sel=2', 10, '/tickets?view=mine&sel=2'],
  ] as const) {
    it(`${url} con ${total} tickets reemplaza por ${target}`, async () => {
      const { el, ids, answer } = await render(url);
      const router = TestBed.inject(Router);
      const navigate = vi.spyOn(router, 'navigate');
      const page = calls[0].query.page!;

      await answer(response([], total, page));
      expect(router.url).toBe(target);
      expect(navigate.mock.lastCall?.[1]?.replaceUrl).toBe(true);
      expect(calls).toHaveLength(2);
      // Mientras tanto sigue el esqueleto, sin "no hay tickets".
      expect(el.querySelector('.empty')).toBeNull();
      expect(ids()).toEqual([]);
    });
  }

  for (const query of ['status=todos', 'priority=Baja', 'systemId=2', 'q=nada']) {
    it(`sin resultados con ${query}: "Limpiar filtros" conserva la vista y enfoca el título`, async () => {
      const { el, get, text, answer, stable } = await render(`/tickets?view=mine&${query}`);
      document.body.appendChild(el);
      await answer(response([]));
      expect(text('.empty h2')).toBe('Ningún ticket coincide');
      expect(text('.empty p')).toBe('Probá sacar un filtro o cambiar la búsqueda.');
      expect(get('.empty a')).toBeNull();

      expect(text('.empty button')).toBe('Limpiar filtros');
      get('.empty button')!.click();
      await stable();
      expect(TestBed.inject(Router).url).toBe('/tickets?view=mine');
      expect(document.activeElement).toBe(get('h1'));
      el.remove();
    });
  }

  it('la cantidad es la región que anuncia, siempre presente y también con cero', async () => {
    const { el, get, text, answer } = await render();
    const count = get('.count')!;
    expect(count.getAttribute('role')).toBe('status');
    expect(text('.count')).toBe('');
    await answer(response([]));
    expect(get('.count')).toBe(count);
    expect(text('.count')).toBe('0 tickets');
    expect(el.querySelectorAll('[role="status"]')).toHaveLength(1);
  });

  for (const [who, url, title] of [
    ['Tecnico', '/tickets?status=Resuelto', 'Tickets'],
    ['Tecnico', '/tickets?status=todos&priority=Alta', 'Tickets'],
    ['Cliente', '/tickets?status=Cerrado', 'Mis tickets'],
    ['Tecnico', '/tickets?priority=Alta', 'Activos del equipo'],
    ['Cliente', '/tickets?q=a', 'Abiertos'],
    ['Tecnico', '/tickets?view=mine&status=todos', 'Asignados a mí'],
  ] as const) {
    it(`${who} en ${url}: titula "${title}"`, async () => {
      role.set(who);
      const { text } = await render(url);
      expect(text('h1')).toBe(title);
    });
  }

  it('con sistema y estado elegido, el título sigue siendo el sistema', async () => {
    const { text, stable } = await render('/tickets?status=todos&systemId=2');
    expect(text('h1')).toBe('Tickets');
    systems.next([{ id: 2, code: 'RRHH', name: 'Legajos' }]);
    await stable();
    expect(text('h1')).toBe('Legajos');
  });

  it('no corrige la página mientras el usuario está yendo a otra pantalla', async () => {
    const { stable, last } = await render('/tickets?page=9');
    const router = TestBed.inject(Router);
    const gate = new ReplaySubject<boolean>(1);
    router.resetConfig([
      ...router.config,
      { path: 'lenta', component: Blank, canActivate: [() => gate] },
    ]);
    const navigation = router.navigateByUrl('/lenta');
    const navigate = vi.spyOn(router, 'navigate');

    // Sin esperar estabilidad: incluiría la navegación retenida.
    last().reply.next(response([], 30, 9));
    expect(navigate).not.toHaveBeenCalled();
    gate.next(true);
    gate.complete();
    expect(await navigation).toBe(true);
    await stable();
    expect(router.url).toBe('/lenta');
  });

  for (const [name, total, url] of [
    ['corrige la página', 10, '/tickets?sel=3'],
    ['deja la página, que sigue existiendo', 30, '/tickets?page=2&sel=3'],
  ] as const) {
    it(`si la página deja de existir mientras solo cambia "sel", ${name}`, async () => {
      const { el, ids, answer, stable, last } = await render('/tickets?page=2&sel=2');
      const router = TestBed.inject(Router);
      await answer(response([26], 30, 2));
      tickets.changes.next();

      const navigation = router.navigateByUrl('/tickets?page=2&sel=3');
      expect(router.currentNavigation()).not.toBeNull();
      // Sin esperar estabilidad: la respuesta tiene que llegar con la navegación en curso.
      last().reply.next(total > 25 ? response([27], total, 2) : response([], total, 2));
      await navigation;
      await stable();
      expect(router.url).toBe(url);
      if (total <= 25) await answer(response([1], total));
      expect(el.querySelector('.skel-row')).toBeNull();
      expect(ids()).toEqual([total > 25 ? '#27' : '#1']);
    });
  }

  it('por sistema pide los activos y usa su nombre en el título y el chip', async () => {
    const { text, chips, stable } = await render('/tickets?systemId=2');
    expect(calls[0].query).toEqual({ status: ACTIVE, systemId: 2, pageSize: 25 });

    systems.next([{ id: 2, code: 'RRHH', name: 'Legajos' }]);
    await stable();
    expect(text('h1')).toBe('Legajos');
    expect(chips()).toEqual(['activos', 'todas', 'Legajos']);
  });

  it('si los sistemas fallan, toma el nombre de las filas', async () => {
    const { text, answer } = await render('/tickets?systemId=3');
    systems.error(new ApiError(500, 'x'));
    await answer(response([1]));
    expect(text('h1')).toBe('Stock y depósitos');
  });

  for (const [name, respond] of [
    ['no existe', () => systems.next([{ id: 2, code: 'RRHH', name: 'Legajos' }])],
    ['no se pudo consultar', () => systems.error(new ApiError(500, 'x'))],
  ] as const) {
    it(`un sistema que ${name}, sin filas: "…" mientras busca y después su número`, async () => {
      const { text, chips, answer, stable } = await render('/tickets?systemId=999');
      await answer(response([]));
      expect(chips()[2]).toBe('…');

      respond();
      await stable();
      expect(chips()[2]).toBe('#999');
      expect(text('h1')).toBe('Activos del equipo');
    });
  }

  for (const [url, selector] of [
    ['/tickets', '[role="alert"] button'],
    ['/tickets?view=mine', '.empty a'],
  ]) {
    it(`al usar "${selector}" el foco pasa al título`, async () => {
      const { el, get, answer, fail, stable } = await render(url);
      // En el documento, para poder comprobar el foco.
      document.body.appendChild(el);
      await (url === '/tickets' ? fail(new ApiError(500, 'x')) : answer(response([])));

      get(selector)!.focus();
      get(selector)!.click();
      await stable();
      expect(document.activeElement).toBe(get('h1'));
      expect(get('h1')!.getAttribute('tabindex')).toBe('-1');
      el.remove();
    });
  }

  it('el Cliente usa sus textos y no tiene las vistas del equipo', async () => {
    role.set('Cliente');
    const { text, go } = await render();
    expect(text('h1')).toBe('Abiertos');
    await go('/tickets?view=waiting');
    expect(text('h1')).toBe('Esperan mi respuesta');
    await go('/tickets?view=unassigned');
    expect(text('h1')).toBe('Abiertos');
    expect(calls[calls.length - 1].query).toEqual({ status: ACTIVE, pageSize: 25 });
  });

  it('vacío en "Asignados a mí": texto del diseño y link a sin asignar', async () => {
    const { get, text, answer } = await render('/tickets?view=mine');
    await answer(response([]));
    // El anuncio lo hace la cantidad: la caja no suma un segundo mensaje.
    expect(get('.empty')?.getAttribute('role')).toBeNull();
    expect(text('.empty h2')).toBe('No tenés tickets asignados');
    expect(text('.empty p')).toBe(
      'Cuando alguien te asigne uno o tomes uno sin asignar, aparece acá.',
    );
    expect(get('.empty a')?.getAttribute('href')).toBe('/tickets?view=unassigned');
    expect(text('.count')).toBe('0 tickets');
    expect(text('.pager .num')).toBe('0–0 de 0');
    expect(get('[role="listbox"]')).toBeNull();
  });

  it('vacío en otra vista no ofrece el link', async () => {
    const { get, text, answer } = await render();
    await answer(response([]));
    expect(text('.empty h2')).toBe('No hay tickets en esta vista');
    expect(get('.empty a, .empty p')).toBeNull();
  });

  it('error con el mensaje de la API; "Reintentar" vuelve a pedir y muestra los datos', async () => {
    const { get, text, ids, answer, fail, stable } = await render('/tickets?view=overdue');
    await fail(new ApiError(500, 'El servidor tuvo un problema.'));
    expect(get('[role="alert"] b')?.textContent).toBe('No pudimos cargar los tickets');
    expect(text('[role="alert"] span')).toBe('El servidor tuvo un problema.');
    expect(text('.count')).toBe('');

    get('[role="alert"] button')!.click();
    await stable();
    expect(get('.skel-row')).not.toBeNull();
    expect(calls).toHaveLength(2);
    expect(calls[1].query).toEqual(calls[0].query);

    await answer(response([7]));
    expect(get('[role="alert"]')).toBeNull();
    expect(ids()).toEqual(['#7']);
  });

  it('tras un error, cambiar de vista sigue andando', async () => {
    const { ids, fail, go, answer } = await render();
    await fail(new ApiError(0, 'Sin conexión.'));
    await go('/tickets?view=mine');
    await answer(response([4]));
    expect(ids()).toEqual(['#4']);
  });

  it('en un cambio rápido de vista gana la última, aunque la vieja responda después', async () => {
    const { text, ids, go, answer } = await render();
    const first = calls[0];
    await go('/tickets?view=resolved');
    expect(first.reply.observed).toBe(false);

    await answer(response([9]));
    await answer(response([1, 2]), first);
    expect(ids()).toEqual(['#9']);
    expect(text('h1')).toBe('Resueltos');
  });

  for (const [name, act] of [
    ['el clic', (row: HTMLElement) => row.click()],
    [
      'Enter',
      (row: HTMLElement) => row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })),
    ],
    [
      'la barra espaciadora',
      (row: HTMLElement) => row.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' })),
    ],
  ] as const) {
    it(`${name} en una fila abre su detalle y conserva la vista`, async () => {
      const { el, answer, stable } = await render('/tickets?view=mine');
      await answer(response([1, 2]));

      act(el.querySelectorAll<HTMLElement>('app-ticket-row')[1]);
      await stable();
      expect(TestBed.inject(Router).url).toBe('/tickets/2?view=mine');
    });
  }

  it('/tickets muestra el listado dentro del shell y otra URL lo deja vacío', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter(routes), ...providers()] });
    const harness = await RouterTestingHarness.create('/tickets');
    const el = harness.fixture.nativeElement as HTMLElement;
    calls[0].reply.next(response([]));
    await harness.fixture.whenStable();
    expect(el.querySelectorAll('.side')).toHaveLength(1);
    expect(el.querySelector('main app-ticket-list')).not.toBeNull();

    await harness.navigateByUrl('/tickets/nuevo');
    await harness.fixture.whenStable();
    expect(el.querySelectorAll('.side')).toHaveLength(1);
    expect(el.querySelector('app-ticket-list')).toBeNull();
  });
});
