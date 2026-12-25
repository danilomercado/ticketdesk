import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { Role } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/http/api-error';
import { TicketListQuery } from '../../shared/ticket-views';
import { stubDialog } from '../../shared/dialog.testing';
import { ToastService } from '../../shared/toast.service';
import { TicketAsideComponent } from './ticket-aside.component';
import { at, detail } from './ticket-detail.fixtures';
import { TicketDetail, TicketListResponse } from './ticket.model';
import { TicketsService } from './tickets.service';

const other = (id: number, company: string | null = 'Distribuidora Paraná Sur') =>
  detail({ id, company, title: `Ticket ${id}` });

describe('TicketAsideComponent', () => {
  let calls: { query: TicketListQuery; reply: Subject<TicketListResponse> }[];
  stubDialog();
  let role: Role;
  let deletions: { id: number; reply: Subject<void> }[];
  const tickets = {
    delete: (id: number) => {
      const reply = new Subject<void>();
      deletions.push({ id, reply });
      return reply;
    },
    list: (query: TicketListQuery) => {
      const reply = new Subject<TicketListResponse>();
      calls.push({ query, reply });
      return reply;
    },
  };

  beforeEach(() => {
    calls = [];
    deletions = [];
    role = 'Tecnico';
  });

  async function render(ticket: TicketDetail = detail()) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: TicketsService, useValue: tickets },
        { provide: AuthService, useValue: { role: () => role } },
      ],
    });
    const fixture = TestBed.createComponent(TicketAsideComponent);
    fixture.componentRef.setInput('ticket', ticket);
    fixture.componentRef.setInput('comments', 2);
    TestBed.tick();
    const el = fixture.nativeElement as HTMLElement;
    const clean = (node: Element) => node.textContent?.replace(/\s+/g, ' ').trim();
    const all = (selector: string) => Array.from(el.querySelectorAll(selector), clean);
    const answer = async (items: TicketDetail[]) => {
      calls[0].reply.next({ items, page: 1, pageSize: 50, total: items.length });
      await fixture.whenStable();
    };
    const fail = async () => {
      calls[0].reply.error(new ApiError(500, 'x'));
      await fixture.whenStable();
    };
    fixture.detectChanges();
    return { fixture, el, all, answer, fail };
  }

  const data = (el: HTMLElement, all: (s: string) => (string | undefined)[]) =>
    all('dt').map((name, i) => `${name}: ${all('dd')[i]}`);

  it('muestra los datos del ticket, con el plazo de la API', async () => {
    const year = new Date().getFullYear();
    const { el, all } = await render();
    expect(data(el, all)).toEqual([
      'Sistema: FACTFacturación',
      'Cliente: Distribuidora Paraná Sur',
      'Contacto: Pablo Giménez',
      'Prioridad: Crítica',
      'Responder en: 1 h (SLA crítica)',
      `Creado: 18/01/${year} 09:41`,
      `Actualizado: 18/01/${year} 10:31`,
    ]);
    expect(el.querySelector('dd time')?.getAttribute('datetime')).toBe(detail().createdAt);
  });

  it('sin empresa no hay cliente, contacto ni búsqueda', async () => {
    const { el, all } = await render(detail({ company: null }));
    expect(all('dt')).not.toContain('Cliente');
    expect(all('dt')).not.toContain('Contacto');
    expect(calls).toEqual([]);
    expect(el.querySelector('.related')).toBeNull();
  });

  it('el recorrido empieza en el alta y sigue con cada cambio', async () => {
    const step = { changedByName: 'x' };
    const { all } = await render(
      detail({
        history: [
          { ...step, from: 'Abierto', to: 'Abierto', changedAt: at(18, 9, 41) },
          { ...step, from: 'Abierto', to: 'EnProgreso', changedAt: at(18, 10, 5) },
          { ...step, from: 'EnProgreso', to: 'Resuelto', changedAt: at(19, 8, 0) },
        ],
      }),
    );
    expect(all('.path li')).toEqual([
      '18/01 09:41Abierto',
      '18/01 10:05En progreso',
      '19/01 08:00Resuelto',
    ]);
  });

  it('"Del mismo cliente": empresa idéntica, sin el actual y hasta dos', async () => {
    const { el, all, answer } = await render();
    expect(calls[0].query).toEqual({
      q: 'Distribuidora Paraná Sur',
      sort: 'newest',
      pageSize: 50,
    });
    expect(el.querySelector('.related')).toBeNull();

    await answer([
      other(20, 'Distribuidora Paraná Sur SA'),
      other(19, null),
      other(12),
      other(11),
      other(9),
      other(8),
    ]);
    expect(all('.related li')).toEqual(['#11Ticket 11', '#9Ticket 9']);
    expect(el.querySelector('.related a')?.getAttribute('href')).toBe('/tickets/11');
  });

  it('recargar el mismo ticket no vuelve a buscar ni vacía la sección', async () => {
    const { fixture, all, answer } = await render();
    await answer([other(11)]);
    fixture.componentRef.setInput('ticket', detail({ title: 'Otro título' }));
    await fixture.whenStable();
    expect(calls).toHaveLength(1);
    expect(all('.related li')).toEqual(['#11Ticket 11']);
  });

  it('sin otros tickets, la sección no aparece', async () => {
    const { el, answer } = await render();
    await answer([other(12)]);
    expect(el.querySelector('.related')).toBeNull();
  });

  it('si la búsqueda falla, la sección no aparece y los datos siguen', async () => {
    const { el, all, fail } = await render();
    await fail();
    expect(el.querySelector('.related, [role="alert"]')).toBeNull();
    expect(all('h2')).toEqual(['Datos', 'Recorrido del estado']);
  });

  const press = async (view: Awaited<ReturnType<typeof render>>, label: string) => {
    Array.from(view.el.querySelectorAll('button'))
      .find((b) => b.textContent!.trim() === label)!
      .click();
    await view.fixture.whenStable();
  };
  const trigger = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('.btn-danger')!;

  for (const other of ['Cliente', 'Tecnico'] as const) {
    it(`${other} no puede eliminar`, async () => {
      role = other;
      const { el } = await render();
      expect(el.querySelector('.btn-danger, dialog')).toBeNull();
    });
  }

  for (const [count, text] of [
    [0, 'No se puede deshacer.'],
    [1, 'Se borra también su comentario. No se puede deshacer.'],
    [2, 'Se borran también sus 2 comentarios. No se puede deshacer.'],
  ] as const) {
    it(`la confirmación cuenta ${count} comentarios`, async () => {
      role = 'Admin';
      const view = await render();
      view.fixture.componentRef.setInput('comments', count);
      await view.fixture.whenStable();
      expect(view.el.querySelector('dialog h2')!.textContent).toBe('¿Eliminar el ticket #12?');
      expect(view.el.querySelector('dialog p')!.textContent).toBe(text);
    });
  }

  it('cancelar el diálogo no borra', async () => {
    role = 'Admin';
    const view = await render();
    trigger(view.el).click();
    expect(view.el.querySelector('dialog')!.open).toBe(true);
    await press(view, 'Conservar ticket');
    expect(view.el.querySelector('dialog')!.open).toBe(false);
    expect(deletions).toHaveLength(0);
  });

  it('confirmar borra una sola vez, avisa y va a la bandeja reemplazando el historial', async () => {
    role = 'Admin';
    const view = await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    trigger(view.el).click();
    await press(view, 'Eliminar ticket');
    // El primero con ese texto es el que abre; la confirmación está en el diálogo.
    view.el.querySelector<HTMLElement>('.btn-danger-solid')!.click();
    await view.fixture.whenStable();
    expect(deletions.map((d) => d.id)).toEqual([12]);
    expect(trigger(view.el).textContent!.trim()).toBe('Eliminando…');
    trigger(view.el).click();
    expect(view.el.querySelector('dialog')!.open).toBe(false);
    deletions[0].reply.next();
    await view.fixture.whenStable();
    expect(TestBed.inject(ToastService).message()?.text).toBe('Ticket #12 eliminado');
    expect(navigate).toHaveBeenCalledWith(['/tickets'], {
      queryParamsHandling: 'preserve',
      replaceUrl: true,
    });
  });

  for (const [status, reloads] of [
    [500, 0],
    [404, 1],
  ]) {
    it(`si borrar falla con ${status}: alerta en el lugar, sin toast`, async () => {
      role = 'Admin';
      const view = await render();
      let gone = 0;
      view.fixture.componentInstance.gone.subscribe(() => gone++);
      view.el.querySelector<HTMLElement>('.btn-danger-solid')!.click();
      await view.fixture.whenStable();
      deletions[0].reply.error(new ApiError(status, 'No se pudo.'));
      await view.fixture.whenStable();
      expect(view.el.querySelector('[role="alert"]')!.textContent!.trim()).toBe('No se pudo.');
      expect(trigger(view.el).getAttribute('aria-disabled')).toBe('false');
      expect(TestBed.inject(ToastService).message()).toBeNull();
      expect(gone).toBe(reloads);
    });
  }

  async function removing() {
    role = 'Admin';
    const view = await render();
    view.el.querySelector<HTMLElement>('.btn-danger-solid')!.click();
    await view.fixture.whenStable();
    let gone = 0;
    view.fixture.componentInstance.gone.subscribe(() => gone++);
    view.fixture.destroy();
    return { gone: () => gone };
  }

  it('destruido: el borrado tardío avisa y no navega', async () => {
    await removing();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    deletions[0].reply.next();
    expect(navigate).not.toHaveBeenCalled();
    expect(TestBed.inject(ToastService).message()?.text).toBe('Ticket #12 eliminado');
  });

  it('destruido: si borrar falla, lo avisa y no pide recargar', async () => {
    const view = await removing();
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    deletions[0].reply.error(new ApiError(404, 'No está.'));
    expect(warn).not.toHaveBeenCalled();
    expect(view.gone()).toBe(0);
    expect(TestBed.inject(ToastService).errors()).toEqual([
      { text: 'No se pudo eliminar el ticket #12.' },
    ]);
    warn.mockRestore();
  });
});
