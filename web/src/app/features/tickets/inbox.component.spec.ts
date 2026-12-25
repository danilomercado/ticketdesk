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
import { ToastService } from '../../shared/toast.service';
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
  let assigned: [number, number | null][];
  let status: 'EnProgreso' | 'Resuelto' | 'Cerrado';
  let owner: number | null;
  let comments: Subject<unknown>[];
  /** Pedido que no responde hasta que el test lo diga, como con la red de verdad. */
  let held: Subject<ReturnType<typeof detail>> | undefined;
  const ticket = (id: number) =>
    detail({ id, title: `Ticket ${id}`, status, assignedToId: owner, assignedToName: 'Otra' });
  const tickets = {
    assign: (id: number, userId: number | null) => {
      assigned.push([id, userId]);
      return of(ticket(id));
    },
    assignees: () => of([]),
    list: (query: TicketListQuery) => {
      const reply = new Subject<TicketListResponse>();
      lists.push({ query, reply });
      return reply;
    },
    get: (id: number) => {
      opened.push(id);
      return missing.includes(id)
        ? throwError(() => new ApiError(404, 'No está.'))
        : (held ?? of(ticket(id)));
    },
    comments: () => of([]),
    addComment: () => {
      const reply = new Subject<unknown>();
      comments.push(reply);
      return reply;
    },
    systems: () => of([]),
    get changes() {
      return changes;
    },
  };

  afterAll(() => localStorage.clear());
  beforeEach(() => {
    localStorage.clear();
    lists = [];
    opened = [];
    missing = [];
    assigned = [];
    comments = [];
    status = 'EnProgreso';
    owner = null;
    held = undefined;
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

    // El ticket sale de la vista: la vista previa sigue abierta y el foco pasa a la que seguía.
    changes.next();
    await answer(response([1, 3]));
    expect(selected()).toEqual([]);
    expect(preview()).toBe('Ticket 2');
    expect(document.activeElement).toBe(rows()[1]);

    // Sin filas, al título.
    changes.next();
    await answer(response([]));
    expect(document.activeElement).toBe(el.querySelector('h1'));
    expect(preview()).toBe('Ticket 2');
  });

  it('si el foco no estaba en la fila que sale, la recarga no lo mueve', async () => {
    const { el, answer } = await render('/tickets?sel=2');
    const input = el.querySelector('input')!;
    input.focus();
    changes.next();
    await answer(response([1, 3]));
    expect(document.activeElement).toBe(input);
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

  function keys(stable: () => Promise<unknown>) {
    return async (key: string, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      });
      (document.activeElement ?? document.body).dispatchEvent(event);
      await stable();
      return event;
    };
  }

  it('J y K mueven la selección y el foco, con replaceUrl y sin pasar de los extremos', async () => {
    const { router, rows, selected, preview, stable } = await render();
    const press = keys(stable);
    const navigate = vi.spyOn(router, 'navigate');
    await press('k');
    expect(selected()).toEqual([]);

    await press('j');
    expect(selected()).toEqual(['#1']);
    expect(preview()).toBe('Ticket 1');
    expect(document.activeElement).toBe(rows()[0]);
    expect(navigate.mock.lastCall?.[1]?.replaceUrl).toBe(true);

    await press('J');
    await press('j', { repeat: true });
    await press('j');
    expect(selected()).toEqual(['#3']);
    await press('k');
    expect(selected()).toEqual(['#2']);
    expect(document.activeElement).toBe(rows()[1]);
    expect(lists).toHaveLength(1);
  });

  it('las flechas sobre la lista hacen lo mismo, y hay una sola parada de Tab', async () => {
    const { rows, selected, stable } = await render('/tickets?sel=2');
    const press = keys(stable);
    const tabbable = () => rows().map((row) => row.getAttribute('tabindex'));
    expect(tabbable()).toEqual(['-1', '0', '-1']);

    rows()[1].focus();
    const down = await press('ArrowDown');
    expect(down.defaultPrevented).toBe(true);
    expect(selected()).toEqual(['#3']);
    expect(tabbable()).toEqual(['-1', '-1', '0']);
    await press('ArrowUp');
    expect(selected()).toEqual(['#2']);
  });

  it('sin elegido, la parada de Tab es la primera fila', async () => {
    const { rows } = await render();
    expect(rows().map((row) => row.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
  });

  for (const [key, expected] of [
    ['j', '#3'],
    ['k', '#1'],
  ]) {
    it(`si el elegido salió de la vista, ${key.toUpperCase()} sigue desde su lugar`, async () => {
      const { selected, preview, answer, stable } = await render('/tickets?sel=2');
      changes.next();
      await answer(response([1, 3]));
      expect(preview()).toBe('Ticket 2');
      await keys(stable)(key);
      expect(selected()).toEqual([expected]);
    });
  }

  it('escribir "j" en la búsqueda no mueve la selección ni bloquea la letra', async () => {
    const { el, selected, preview, stable } = await render();
    el.querySelector('input')!.focus();
    const event = await keys(stable)('j');
    expect(event.defaultPrevented).toBe(false);
    expect(selected()).toEqual([]);
    expect(preview()).toBeNull();
  });

  for (const [name, init] of [
    ['Ctrl', { ctrlKey: true }],
    ['Alt', { altKey: true }],
    ['Meta', { metaKey: true }],
  ] as const) {
    it(`con ${name} no actúa`, async () => {
      const { selected, stable } = await render();
      const event = await keys(stable)('j', init);
      expect(event.defaultPrevented).toBe(false);
      expect(selected()).toEqual([]);
    });
  }

  it('R pone el foco en la respuesta y / en el buscador', async () => {
    const { el, stable } = await render('/tickets?sel=2');
    const press = keys(stable);
    await press('r');
    expect(document.activeElement).toBe(el.querySelector('textarea'));
    // Escribiendo, los atajos no actúan.
    await press('/');
    expect(document.activeElement).toBe(el.querySelector('textarea'));
    (document.activeElement as HTMLElement).blur();
    const slash = await press('/');
    expect(slash.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(el.querySelector('.search input'));
  });

  it('A me asigna el ticket', async () => {
    const { stable } = await render('/tickets?sel=2');
    await keys(stable)('a');
    expect(assigned).toEqual([[2, 3]]);
  });

  for (const [name, setup] of [
    ['ya es mío', () => (owner = 3)],
    ['está cerrado', () => (status = 'Cerrado')],
    ['soy Cliente', () => role.set('Cliente')],
    ['la tecla queda apretada', () => undefined],
  ] as const) {
    it(`A no hace nada si ${name}`, async () => {
      setup();
      const { stable } = await render('/tickets?sel=2');
      await keys(stable)('a', { repeat: name === 'la tecla queda apretada' });
      expect(assigned).toEqual([]);
    });
  }

  it('A, E y R sin elegido no hacen nada', async () => {
    const { el, stable } = await render();
    const press = keys(stable);
    for (const key of ['a', 'e', 'r']) await press(key);
    expect(assigned).toEqual([]);
    expect(opened).toEqual([]);
    expect(el.querySelector('[aria-expanded="true"]')).toBeNull();
  });

  it('E abre el menú de estado, y con él abierto los atajos se ignoran', async () => {
    const { el, selected, stable } = await render('/tickets?sel=2');
    const press = keys(stable);
    await press('e');
    expect(el.querySelector('.status [role="listbox"]')).not.toBeNull();
    await press('j');
    expect(selected()).toEqual(['#2']);
    await press('Escape');
    await press('j');
    expect(selected()).toEqual(['#3']);
  });

  it('E en un ticket sin transiciones no hace nada', async () => {
    status = 'Cerrado';
    const { el, stable } = await render('/tickets?sel=2');
    await keys(stable)('e');
    expect(el.querySelector('[aria-expanded="true"]')).toBeNull();
  });

  it('con un diálogo abierto se ignoran', async () => {
    const { el, selected, stable } = await render('/tickets?sel=2');
    el.querySelector('dialog')!.showModal();
    await keys(stable)('j');
    expect(selected()).toEqual(['#2']);
  });

  for (const [who, isWide, expected] of [
    ['Tecnico', true, ['J K moverse', 'A asignarme', 'E estado', 'R responder']],
    ['Cliente', true, ['J K moverse', 'R responder']],
    ['Tecnico', false, ['J K moverse']],
  ] as const) {
    it(`pie de ${who} en pantalla ${isWide ? 'ancha' : 'angosta'}`, async () => {
      role.set(who);
      wide.set(isWide);
      const { el } = await render('/tickets?sel=2');
      const hints = Array.from(el.querySelectorAll('.keys'), (k) =>
        k.textContent!.replace(/\s+/g, ' ').trim(),
      );
      expect(hints).toEqual(expected);
    });
  }

  for (const [name, who, of_, url, shown] of [
    ['Cliente con un Resuelto', 'Cliente', 'Resuelto', '/tickets?sel=2', true],
    ['Cliente con uno En progreso', 'Cliente', 'EnProgreso', '/tickets?sel=2', false],
    ['equipo con un Cerrado', 'Tecnico', 'Cerrado', '/tickets?sel=2', false],
    ['equipo sin elegido', 'Tecnico', 'EnProgreso', '/tickets', false],
  ] as const) {
    it(`"E estado" en el pie, ${name}: ${shown ? 'está' : 'no está'}`, async () => {
      role.set(who);
      status = of_;
      const { el } = await render(url);
      expect(el.querySelector('.list-foot')!.textContent!.includes('estado')).toBe(shown);
    });
  }

  it('elegir en la página 2 no vuelve a la 1', async () => {
    const { router, click, answer } = await render('/tickets?page=2', null);
    await answer({ ...response([26, 27], 40), page: 2 });
    await click(1);
    expect(router.url).toBe('/tickets?page=2&sel=27');
  });

  for (const [key, expected] of [
    ['j', '#4'],
    ['k', '#2'],
  ]) {
    it(`con cinco filas, ${key.toUpperCase()} sigue desde el lugar de la que salió`, async () => {
      const { selected, answer, stable } = await render('/tickets?sel=3', [1, 2, 3, 4, 5]);
      changes.next();
      await answer(response([1, 2, 4, 5]));
      await keys(stable)(key);
      expect(selected()).toEqual([expected]);
    });
  }

  it('J en la última, ya elegida, le devuelve el foco sin navegar', async () => {
    const { router, rows, stable } = await render('/tickets?sel=3');
    const navigate = vi.spyOn(router, 'navigate');
    expect(document.activeElement).toBe(document.body);
    await keys(stable)('j');
    expect(document.activeElement).toBe(rows()[2]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('una tecla que otro ya atendió no es un atajo', async () => {
    const { selected, stable } = await render();
    document.body.addEventListener('keydown', (e) => e.preventDefault(), { once: true });
    await keys(stable)('j');
    expect(selected()).toEqual([]);
  });

  it('"Desactivar atajos" apaga las letras y "/", no las flechas, y se puede deshacer', async () => {
    const { el, rows, selected, click, stable } = await render('/tickets?sel=2');
    const press = keys(stable);
    const toggle = () => el.querySelector<HTMLButtonElement>('.toggle')!;
    const hints = () => el.querySelectorAll('.keys, .search .kbd').length;
    expect(toggle().textContent!.trim()).toBe('Desactivar atajos');
    expect(hints()).toBe(5);

    await click(1);
    toggle().focus();
    toggle().click();
    await stable();
    expect(toggle().textContent!.trim()).toBe('Activar atajos');
    expect(document.activeElement).toBe(toggle());
    expect(hints()).toBe(0);
    for (const key of ['j', 'k', 'a', 'e', 'r', '/']) {
      expect((await press(key)).defaultPrevented).toBe(false);
    }
    expect(selected()).toEqual(['#2']);
    expect(assigned).toEqual([]);
    expect(el.querySelector('[aria-expanded="true"]')).toBeNull();
    expect(document.activeElement).toBe(toggle());

    rows()[1].focus();
    await press('ArrowDown');
    expect(selected()).toEqual(['#3']);

    toggle().click();
    await stable();
    expect(hints()).toBeGreaterThan(0);
    await press('k');
    expect(selected()).toEqual(['#2']);
  });

  it('apagados en una visita anterior, arrancan apagados', async () => {
    localStorage.setItem('ticketdesk.atajos', 'off');
    const { el, selected, stable } = await render();
    await keys(stable)('j');
    expect(selected()).toEqual([]);
    expect(el.querySelector('.toggle')!.textContent!.trim()).toBe('Activar atajos');
    expect(el.querySelector('.search .kbd')).toBeNull();
  });

  it('angosta: J mueve la fila activa sin abrir nada', async () => {
    wide.set(false);
    const { router, selected, rows, stable } = await render();
    await keys(stable)('j');
    expect(router.url).toBe('/tickets?sel=1');
    expect(selected()).toEqual(['#1']);
    expect(document.activeElement).toBe(rows()[0]);
    expect(opened).toEqual([]);
  });

  async function draft(text = 'Lo reviso') {
    const view = await render('/tickets?sel=2');
    const field = view.el.querySelector('textarea')!;
    field.value = text;
    field.dispatchEvent(new Event('input'));
    await view.stable();
    // El de la bandeja es el último: la vista previa trae el suyo.
    const dialog = Array.from(view.el.querySelectorAll('dialog')).at(-1)!;
    const [keep, confirm] = Array.from(dialog.querySelectorAll('button'));
    const press = keys(view.stable);
    const button = async (target: HTMLElement) => {
      target.click();
      await view.stable();
    };
    // Fuera de la caja, donde los atajos valen.
    const leave = () => view.rows()[1].focus();
    return { ...view, field, dialog, keep, confirm, press, button, leave };
  }

  for (const [name, act] of [
    ['J', (view: Awaited<ReturnType<typeof draft>>) => view.press('j')],
    ['K', (view: Awaited<ReturnType<typeof draft>>) => view.press('k')],
    ['el clic en otra fila', (view: Awaited<ReturnType<typeof draft>>) => view.click(2)],
  ] as const) {
    it(`con texto sin enviar, ${name} pide confirmar; "Seguir escribiendo" no cambia nada`, async () => {
      const view = await draft();
      view.leave();
      await act(view);
      expect(view.dialog.open).toBe(true);
      expect(view.dialog.querySelector('h2')?.textContent).toBe('¿Descartar la respuesta?');
      expect(view.dialog.querySelector('p')?.textContent).toBe('Lo que escribiste no se envió.');
      expect([view.keep.textContent?.trim(), view.confirm.textContent?.trim()]).toEqual([
        'Seguir escribiendo',
        'Descartar',
      ]);
      await view.button(view.keep);
      expect(view.dialog.open).toBe(false);
      expect(view.router.url).toBe('/tickets?sel=2');
      expect(view.field.value).toBe('Lo reviso');
    });
  }

  it('"Descartar" cambia de ticket, con el foco en la fila y la caja vacía', async () => {
    const view = await draft();
    view.leave();
    await view.press('j');
    held = new Subject();
    await view.button(view.confirm);
    expect(view.router.url).toBe('/tickets?sel=3');
    expect(document.activeElement).toBe(view.rows()[2]);
    held.next(ticket(3));
    held.complete();
    await view.stable();
    expect(view.el.querySelector('textarea')!.value).toBe('');
  });

  it('el foco está en la caja antes de abrir el diálogo, que ahí lo devuelve', async () => {
    const view = await draft();
    view.leave();
    const show = view.dialog.showModal.bind(view.dialog);
    let focused: Element | null = null;
    view.dialog.showModal = () => {
      focused = document.activeElement;
      show();
    };
    await view.press('j');
    expect(focused).toBe(view.field);
  });

  for (const [end, finish, failures] of [
    ['bien', (reply: Subject<unknown>) => (reply.next({}), reply.complete()), []],
    [
      'mal',
      (reply: Subject<unknown>) => reply.error(new ApiError(500, 'x')),
      [{ text: 'No se pudo enviar la respuesta en #2.' }],
    ],
  ] as const) {
    it(`con la respuesta en camino, J no pregunta; si termina ${end}, no se pierde el aviso`, async () => {
      const view = await draft();
      view.el.querySelector<HTMLElement>('app-ticket-reply .btn-primary')!.click();
      await view.stable();
      view.leave();
      await view.press('j');
      expect(view.dialog.open).toBe(false);
      expect(view.router.url).toBe('/tickets?sel=3');

      finish(comments[0]);
      await view.stable();
      const toasts = TestBed.inject(ToastService);
      expect(toasts.errors()).toEqual(failures);
      expect(toasts.message()?.text).toBe(end === 'bien' ? 'Respuesta enviada en #2' : undefined);
      expect(view.el.querySelector('textarea')!.value).toBe('');
    });
  }

  it('con la caja en blanco o el clic en la misma fila no pregunta', async () => {
    const same = await draft();
    await same.click(1);
    expect(same.dialog.open).toBe(false);

    same.field.value = '   ';
    same.field.dispatchEvent(new Event('input'));
    await same.click(0);
    expect(same.dialog.open).toBe(false);
    expect(same.router.url).toBe('/tickets?sel=1');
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
