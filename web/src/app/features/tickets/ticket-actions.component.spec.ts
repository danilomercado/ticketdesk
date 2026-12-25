import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { Role } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/http/api-error';
import { stubDialog } from '../../shared/dialog.testing';
import { TicketStatus } from '../../shared/ticket-meta';
import { ToastService } from '../../shared/toast.service';
import { TicketActionsComponent } from './ticket-actions.component';
import { detail } from './ticket-detail.fixtures';
import { AssignableUser, TicketDetail } from './ticket.model';
import { TicketsService } from './tickets.service';

describe('TicketActionsComponent', () => {
  stubDialog();
  let calls: { kind: string; value: unknown; reply: Subject<TicketDetail> }[];
  let users: Subject<AssignableUser[]>[];
  const request = (kind: string, value: unknown) => {
    const reply = new Subject<TicketDetail>();
    calls.push({ kind, value, reply });
    return reply;
  };
  const tickets = {
    changeStatus: (_: number, status: TicketStatus) => request('status', status),
    assign: (_: number, userId: number | null) => request('assign', userId),
    assignees: () => {
      const reply = new Subject<AssignableUser[]>();
      users.push(reply);
      return reply;
    },
  };

  beforeEach(() => {
    calls = [];
    users = [];
  });
  afterEach(() => document.body.replaceChildren());

  async function render(role: Role = 'Tecnico', changes: Partial<TicketDetail> = {}) {
    TestBed.configureTestingModule({
      providers: [
        { provide: TicketsService, useValue: tickets },
        { provide: AuthService, useValue: { role: () => role } },
      ],
    });
    const fixture = TestBed.createComponent(TicketActionsComponent);
    fixture.componentRef.setInput('ticket', detail(changes));
    const emitted: (TicketDetail | undefined)[] = [];
    fixture.componentInstance.changed.subscribe((ticket) => emitted.push(ticket));
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    const stable = () => fixture.whenStable();
    await stable();
    const get = (selector: string) => el.querySelector<HTMLElement>(selector)!;
    const click = async (node: HTMLElement) => {
      node.click();
      await stable();
    };
    const options = () =>
      Array.from(el.querySelectorAll<HTMLElement>('[role="option"]'), (o) =>
        o.textContent!.replace(/\s+/g, ' ').trim(),
      );
    const option = (label: string) =>
      Array.from(el.querySelectorAll<HTMLElement>('[role="option"]')).find((o) =>
        o.textContent!.trim().endsWith(label),
      )!;
    const button = (label: string) =>
      Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.trim() === label)!;
    const openStatus = () => click(get('.status button'));
    const openAssignee = () => click(get('.assignee button'));
    const loadUsers = async () => {
      users.at(-1)!.next([{ id: 5, name: 'Sofía Benítez' }]);
      users.at(-1)!.complete();
      await stable();
    };
    return {
      fixture,
      el,
      get,
      click,
      options,
      option,
      button,
      openStatus,
      openAssignee,
      loadUsers,
      stable,
      emitted,
    };
  }

  for (const [status, expected, resolve] of [
    ['Abierto', ['En progreso', 'En espera', 'Resuelto'], true],
    ['EnProgreso', ['En espera', 'Resuelto'], true],
    ['EnEspera', ['En progreso', 'Resuelto'], true],
    ['Resuelto', ['Cerrado', 'Abierto'], false],
  ] as const) {
    it(`equipo en ${status}: solo las transiciones válidas`, async () => {
      const view = await render('Tecnico', { status });
      await view.openStatus();
      expect(view.options()).toEqual(expected);
      expect(!!view.button('Marcar resuelto')).toBe(resolve);
    });
  }

  it('Cerrado: estado como texto y sin "Marcar resuelto"', async () => {
    const view = await render('Admin', { status: 'Cerrado' });
    expect(view.el.querySelector('.status, app-option-menu.status')).toBeNull();
    expect(view.el.querySelector('app-status-badge')!.textContent).toBe('Cerrado');
    expect(view.button('Marcar resuelto')).toBeUndefined();
  });

  it('el Cliente ve el asignado como texto y solo cambia el estado de uno Resuelto', async () => {
    const open = await render('Cliente', { status: 'Abierto' });
    expect(open.el.querySelector('app-option-menu')).toBeNull();
    expect(open.get('.who').textContent).toContain('Lucía Ferreyra');
    TestBed.resetTestingModule();
    document.body.replaceChildren();
    const resolved = await render('Cliente', { status: 'Resuelto' });
    await resolved.openStatus();
    expect(resolved.options()).toEqual(['Cerrado', 'Abierto']);
    expect(users).toHaveLength(0);
  });

  it('los asignables se piden recién al abrir, con "Sin asignar" y el inactivo actual', async () => {
    const view = await render();
    expect(users).toHaveLength(0);
    await view.openAssignee();
    expect(users).toHaveLength(1);
    await view.loadUsers();
    expect(view.options()).toEqual(['Sin asignar', 'SB Sofía Benítez', 'LF Lucía Ferreyra']);
    expect(document.activeElement).toBe(view.option('Lucía Ferreyra'));
    await view.click(view.option('Sin asignar'));
    expect(calls.map(({ kind, value }) => [kind, value])).toEqual([['assign', null]]);
  });

  for (const [name, text] of [
    ['Sofía Benítez', 'Ticket #12 asignado a Sofía Benítez'],
    [null, 'Ticket #12 sin asignar'],
  ] as const) {
    it(`al confirmar avisa "${text}"`, async () => {
      const view = await render();
      await view.openAssignee();
      await view.loadUsers();
      await view.click(view.option(name ?? 'Sin asignar'));
      calls[0].reply.next(detail({ assignedToId: name ? 5 : null, assignedToName: name }));
      expect(TestBed.inject(ToastService).message()?.text).toBe(text);
    });
  }

  it('si falla la lista de asignables, ofrece reintentar', async () => {
    const view = await render();
    await view.openAssignee();
    users[0].error(new ApiError(500, 'x'));
    await view.stable();
    await view.click(view.button('Reintentar'));
    expect(users).toHaveLength(2);
  });

  it('muestra el valor nuevo recién cuando la API confirma; mientras, deshabilitado y con foco', async () => {
    const view = await render();
    view.button('Marcar resuelto').focus();
    await view.click(view.button('Marcar resuelto'));
    expect(calls[0].value).toBe('Resuelto');
    expect(view.emitted).toHaveLength(0);
    expect(view.get('app-status-badge').textContent).toBe('En progreso');
    expect(document.activeElement).toBe(view.button('Marcar resuelto'));
    for (const selector of ['.status button', '.assignee button']) {
      expect(view.get(selector).getAttribute('aria-disabled')).toBe('true');
    }
    await view.click(view.button('Marcar resuelto'));
    await view.openStatus();
    expect(view.options()).toEqual([]);
    expect(calls).toHaveLength(1);
    const updated = detail({ status: 'Resuelto' });
    expect(TestBed.inject(ToastService).message()).toBeNull();
    calls[0].reply.next(updated);
    await view.stable();
    expect(TestBed.inject(ToastService).message()?.text).toBe('Ticket #12: Resuelto');
    expect(view.emitted).toEqual([updated]);
  });

  for (const status of [400, 403, 404, 409]) {
    it(`${status}: pide recargar y avisa sin el texto de la API`, async () => {
      const view = await render();
      await view.click(view.button('Marcar resuelto'));
      calls[0].reply.error(new ApiError(status, 'No se puede pasar de EnProgreso a Resuelto.'));
      await view.stable();
      expect(view.get('[role="alert"]').textContent!.trim()).toBe(
        'El ticket cambió mientras tanto. Ya ves la última versión.',
      );
      expect(view.emitted).toEqual([undefined]);
      expect(TestBed.inject(ToastService).message()).toBeNull();
      expect(view.get('app-status-badge').textContent).toBe('En progreso');
    });
  }

  it('otro error: alerta, se ve el valor real y se puede volver a intentar', async () => {
    const view = await render();
    await view.click(view.button('Marcar resuelto'));
    calls[0].reply.error(new ApiError(500, 'El servidor tuvo un problema.'));
    await view.stable();
    expect(view.get('[role="alert"]').textContent!.trim()).toBe('El servidor tuvo un problema.');
    expect(view.emitted).toHaveLength(0);
    await view.click(view.button('Marcar resuelto'));
    expect(calls).toHaveLength(2);
    expect(view.el.querySelector('[role="alert"]')).toBeNull();
  });

  it('cerrar pide confirmación; "Dejarlo resuelto" no cambia nada', async () => {
    const view = await render('Admin', { status: 'Resuelto' });
    await view.openStatus();
    await view.click(view.option('Cerrado'));
    const dialog = view.el.querySelector('dialog')!;
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector('h2')!.textContent).toBe('¿Cerrar el ticket #12?');
    expect(dialog.querySelector('p')!.textContent).toBe(
      'Un ticket cerrado no se puede reabrir ni responder.',
    );
    await view.click(view.button('Dejarlo resuelto'));
    expect(calls).toHaveLength(0);
    await view.openStatus();
    await view.click(view.option('Cerrado'));
    await view.click(view.button('Cerrar ticket'));
    expect(calls.map((c) => c.value)).toEqual(['Cerrado']);
  });

  it('reabrir no pide confirmación', async () => {
    const view = await render('Cliente', { status: 'Resuelto' });
    await view.openStatus();
    await view.click(view.option('Abierto'));
    expect(calls.map((c) => c.value)).toEqual(['Abierto']);
  });

  // Cambio de ticket con el pedido en curso. El emit de un destruido solo se ve en la consola.
  it('destruido: la confirmación tardía avisa el éxito y no toca nada más', async () => {
    const view = await render();
    await view.click(view.button('Marcar resuelto'));
    view.fixture.destroy();
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    calls[0].reply.next(detail({ status: 'Resuelto' }));
    expect(warn).not.toHaveBeenCalled();
    expect(view.emitted).toHaveLength(0);
    expect(TestBed.inject(ToastService).message()?.text).toBe('Ticket #12: Resuelto');
    expect(TestBed.inject(ToastService).errors()).toEqual([]);
    warn.mockRestore();
  });

  for (const [what, label, text] of [
    ['el estado', 'Marcar resuelto', 'No se pudo cambiar el estado de #12.'],
    ['el asignado', 'Sin asignar', 'No se pudo cambiar el asignado de #12.'],
  ] as const) {
    it(`destruido: si falla ${what}, lo avisa nombrando el ticket`, async () => {
      const view = await render();
      if (label === 'Sin asignar') {
        await view.openAssignee();
        await view.loadUsers();
        await view.click(view.option(label));
      } else {
        await view.click(view.button(label));
      }
      view.fixture.destroy();
      const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
      calls[0].reply.error(new ApiError(409, 'No.'));
      expect(warn).not.toHaveBeenCalled();
      expect(view.emitted).toHaveLength(0);
      expect(TestBed.inject(ToastService).errors()).toEqual([{ text }]);
      warn.mockRestore();
    });
  }
});
