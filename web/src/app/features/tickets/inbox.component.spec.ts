import { Location } from '@angular/common';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, Subject, throwError } from 'rxjs';
import { Role } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/http/api-error';
import { stubDialog } from '../../shared/dialog.testing';
import { TicketListQuery } from '../../shared/ticket-views';
import { WIDE_SCREEN } from '../../shared/wide-screen';
import { InboxComponent } from './inbox.component';
import { detail } from './ticket-detail.fixtures';
import { TicketListResponse } from './ticket.model';
import { TicketsService } from './tickets.service';

@Component({ template: '' })
class Blank {}

const response = (ids: number[], total = ids.length): TicketListResponse => ({
  items: ids.map((id) => detail({ id, title: `Ticket ${id}` })),
  page: 1,
  pageSize: 25,
  total,
});

describe('InboxComponent', () => {
  stubDialog();
  const role = signal<Role>('Tecnico');
  const wide = signal(true);
  let lists: { query: TicketListQuery; reply: Subject<TicketListResponse> }[];
  let opened: number[];
  let changes: Subject<void>;
  let missing: number[];
  const tickets = {
    list: (query: TicketListQuery) => {
      const reply = new Subject<TicketListResponse>();
      lists.push({ query, reply });
      return reply;
    },
    get: (id: number) => {
      opened.push(id);
      return missing.includes(id)
        ? throwError(() => new ApiError(404, 'No está.'))
        : of(detail({ id, title: `Ticket ${id}` }));
    },
    comments: () => of([]),
    systems: () => of([]),
    get changes() {
      return changes;
    },
  };

  beforeEach(() => {
    lists = [];
    opened = [];
    missing = [];
    changes = new Subject();
    role.set('Tecnico');
    wide.set(true);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'tickets', component: InboxComponent },
            { path: 'tickets/:id', component: Blank },
          ],
          withComponentInputBinding(),
        ),
        { provide: TicketsService, useValue: tickets },
        { provide: AuthService, useValue: { role, user: () => ({ id: 3 }) } },
        { provide: WIDE_SCREEN, useValue: wide },
      ],
    });
  });

  async function render(url = '/tickets', ids: number[] | null = [1, 2, 3]) {
    const harness = await RouterTestingHarness.create(url);
    const router = TestBed.inject(Router);
    router.setUpLocationChangeListener();
    const el = harness.routeNativeElement!;
    document.body.appendChild(el);
    const stable = () => harness.fixture.whenStable();
    const answer = async (data: TicketListResponse) => {
      lists[lists.length - 1].reply.next(data);
      await stable();
    };
    await stable();
    if (ids) await answer(response(ids));
    const get = (selector: string) => el.querySelector<HTMLElement>(selector);
    const rows = () => Array.from(el.querySelectorAll<HTMLElement>('app-ticket-row'));
    const selected = () =>
      rows()
        .filter((row) => row.getAttribute('aria-selected') === 'true')
        .map((row) => row.querySelector('.id')!.textContent);
    const preview = () => get('app-ticket-detail h2')?.textContent?.trim() ?? null;
    const click = async (index: number) => {
      rows()[index].click();
      await stable();
    };
    const go = async (to: string) => {
      await router.navigateByUrl(to);
      await stable();
    };
    return { el, router, get, rows, selected, preview, click, go, answer, stable };
  }
  afterEach(() => document.body.replaceChildren());

  it('sin elegido invita a elegir y no pide ningún ticket', async () => {
    const { get, preview } = await render();
    expect(get('.pane .empty h2')?.textContent).toBe('Elegí un ticket');
    expect(get('.pane .empty p')?.textContent).toBe('Se abre acá, sin salir de la bandeja.');
    expect(preview()).toBeNull();
    expect(opened).toEqual([]);
  });

  for (const [name, respond] of [
    ['vacía', () => lists[0].reply.next(response([]))],
    ['con error', () => lists[0].reply.error(new ApiError(500, 'x'))],
    ['cargando', () => undefined],
  ] as const) {
    it(`con la bandeja ${name} no muestra la invitación`, async () => {
      const { el, stable } = await render('/tickets', null);
      respond();
      await stable();
      expect(el.querySelector('.pane')?.textContent).not.toContain('Elegí');
    });
  }

  it('el clic en una fila elige, suma al historial y no vuelve a pedir el listado', async () => {
    const { router, selected, preview, click, get } = await render('/tickets?view=mine');
    const navigate = vi.spyOn(router, 'navigate');
    await click(1);
    expect(router.url).toBe('/tickets?view=mine&sel=2');
    expect(navigate.mock.lastCall?.[1]?.replaceUrl).toBe(false);
    expect(selected()).toEqual(['#2']);
    expect(preview()).toBe('Ticket 2');
    expect(get('.pane .trail, .pane app-ticket-aside')).toBeNull();
    expect(lists).toHaveLength(1);
    expect('sel' in lists[0].query).toBe(false);
  });

  it('F5 con "sel" lo abre, y atrás vuelve al anterior', async () => {
    const { router, selected, preview, click, stable } = await render('/tickets?sel=3');
    expect(selected()).toEqual(['#3']);
    expect(preview()).toBe('Ticket 3');
    await click(0);
    TestBed.inject(Location).back();
    await vi.waitFor(() => expect(router.url).toBe('/tickets?sel=3'));
    await stable();
    expect(selected()).toEqual(['#3']);
    expect(preview()).toBe('Ticket 3');
    expect(lists).toHaveLength(1);
  });

  it('un "sel" inválido se ignora', async () => {
    const { get, selected } = await render('/tickets?sel=abc');
    expect(selected()).toEqual([]);
    expect(get('.pane .empty h2')).not.toBeNull();
    expect(opened).toEqual([]);
  });

  it('un "sel" que no existe muestra el "no encontrado"', async () => {
    missing = [99];
    const { preview } = await render('/tickets?sel=99');
    expect(preview()).toBe('No encontramos este ticket');
  });

  for (const act of ['filtro', 'vista', 'orden', 'página']) {
    it(`cambiar ${act} quita el elegido`, async () => {
      const { router, get, stable } = await render('/tickets?sel=2', null);
      await lists[0].reply.next(response([1, 2], 60));
      await stable();
      if (act === 'vista') await router.navigateByUrl('/tickets?view=mine');
      else if (act === 'página') get('[aria-label="Página siguiente"]')!.click();
      else {
        const name = act === 'orden' ? 'Orden' : 'Prioridad';
        const select = get(`select[aria-label="${name}"]`) as HTMLSelectElement;
        select.value = act === 'orden' ? 'newest' : 'Alta';
        select.dispatchEvent(new Event('change'));
      }
      await stable();
      expect(router.url).not.toContain('sel=');
    });
  }

  it('"Abrir" y Enter van al detalle con los filtros y sin "sel"', async () => {
    const { router, get, rows, stable } = await render('/tickets?view=mine&sel=2');
    expect(get('.open')?.getAttribute('href')).toBe('/tickets/2?view=mine');
    expect(get('.pane a[href*="editar"]')).toBeNull();

    rows()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await stable();
    expect(router.url).toBe('/tickets/2?view=mine');
  });

  it('angosta: no hay vista previa ni se pide el ticket, y el clic navega', async () => {
    wide.set(false);
    const { router, get, selected, click } = await render('/tickets?sel=2');
    expect(get('.pane')).toBeNull();
    expect(selected()).toEqual(['#2']);
    expect(opened).toEqual([]);
    await click(0);
    expect(router.url).toBe('/tickets/1');
  });

  it('al cruzar 1100 px la vista previa se saca y vuelve, con el mismo elegido', async () => {
    const { router, get, preview, stable } = await render('/tickets?sel=2');
    wide.set(false);
    await stable();
    expect(get('.pane')).toBeNull();
    wide.set(true);
    await stable();
    expect(preview()).toBe('Ticket 2');
    expect(router.url).toBe('/tickets?sel=2');
    expect(lists).toHaveLength(1);
  });

  it('tras un cambio recarga sin esqueleto y conserva filas, foco y elegido', async () => {
    const { el, rows, selected, preview, answer, stable } = await render('/tickets?sel=2');
    const row = rows()[1];
    row.focus();
    changes.next();
    await stable();
    expect(lists).toHaveLength(2);
    expect(el.querySelector('app-ticket-list .skel-row')).toBeNull();
    await answer(response([1, 2, 3]));
    expect(rows()[1]).toBe(row);
    expect(document.activeElement).toBe(row);
    expect(selected()).toEqual(['#2']);

    // El ticket sale de la vista: la vista previa sigue abierta.
    changes.next();
    await answer(response([1, 3]));
    expect(selected()).toEqual([]);
    expect(preview()).toBe('Ticket 2');
  });

  it('si la recarga en segundo plano falla queda la lista anterior', async () => {
    const { el, rows, stable } = await render();
    changes.next();
    lists[1].reply.error(new ApiError(500, 'x'));
    await stable();
    expect(rows()).toHaveLength(3);
    expect(el.querySelector('app-ticket-list [role="alert"]')).toBeNull();
  });

  it('un cambio durante la primera carga que falla muestra el error, no un esqueleto eterno', async () => {
    const { el, stable } = await render('/tickets', null);
    changes.next();
    lists[1].reply.error(new ApiError(500, 'x'));
    await stable();
    expect(el.querySelector('app-ticket-list [role="alert"]')).not.toBeNull();
  });

  it('elegir un ticket no descarta la búsqueda pendiente', async () => {
    const { el, click, router } = await render();
    const input = el.querySelector('input')!;
    input.value = 'cuit';
    input.dispatchEvent(new Event('input'));
    await click(0);
    await vi.waitFor(() => expect(router.url).toBe('/tickets?q=cuit'));
    expect(input.value).toBe('cuit');
  });
});
