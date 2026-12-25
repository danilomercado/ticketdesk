import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, of, Subject, throwError } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/http/api-error';
import { TicketStatus } from '../../shared/ticket-meta';
import { TicketDetailComponent } from './ticket-detail.component';
import { comment, detail } from './ticket-detail.fixtures';
import { CommentItem, TicketDetail } from './ticket.model';
import { TicketsService } from './tickets.service';

@Component({
  imports: [TicketDetailComponent],
  template: '<app-ticket-detail [id]="id()" />',
})
class Host {
  readonly id = signal(12);
}

describe('TicketDetailComponent', () => {
  let calls: { id: number; ticket: Subject<TicketDetail>; comments: Subject<CommentItem[]> }[];
  const tickets = {
    get: (id: number) => {
      const call = {
        id,
        ticket: new Subject<TicketDetail>(),
        comments: new Subject<CommentItem[]>(),
      };
      calls.push(call);
      return call.ticket;
    },
    comments: () => calls[calls.length - 1].comments,
    list: () => NEVER,
    addComment: () => of(comment()),
    changeStatus: (id: number, status: TicketStatus) => of(detail({ id, status })),
  };
  const providers = [
    { provide: TicketsService, useValue: tickets },
    { provide: AuthService, useValue: { role: () => 'Tecnico' } },
  ];

  beforeEach(() => (calls = []));

  async function render(url = '/tickets/12') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [{ path: 'tickets/:id', component: TicketDetailComponent }],
          withComponentInputBinding(),
        ),
        ...providers,
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    const el = harness.routeNativeElement!;
    const stable = () => harness.fixture.whenStable();
    const answer = async (
      ticket = detail(),
      comments: CommentItem[] = [],
      call = calls.at(-1)!,
    ) => {
      call.ticket.next(ticket);
      call.ticket.complete();
      call.comments.next(comments);
      call.comments.complete();
      await stable();
    };
    const fail = async (part: 'ticket' | 'comments', status: number) => {
      calls.at(-1)![part].error(new ApiError(status, 'Falló.'));
      await stable();
    };
    const go = async (to: string) => {
      await harness.navigateByUrl(to);
      await stable();
    };
    const get = (selector: string) => el.querySelector<HTMLElement>(selector);
    const text = (selector: string) => get(selector)?.textContent?.replace(/\s+/g, ' ').trim();
    const props = () =>
      Array.from(el.querySelectorAll('.props > div'), (d) =>
        Array.from(d.children, (c) => c.textContent?.replace(/\s+/g, ' ').trim()).join(': '),
      );
    await stable();
    return { el, get, text, props, answer, fail, go, stable };
  }

  it('pide ticket y comentarios a la vez y muestra el esqueleto', async () => {
    const { get, text, answer } = await render();
    expect(calls.map((c) => c.id)).toEqual([12]);
    expect(calls[0].comments.observed).toBe(true);
    expect(get('[aria-busy="true"]')).not.toBeNull();
    expect(text('h1')).toBe('Ticket #12');

    await answer(detail(), [comment()]);
    expect(get('[aria-busy]')).toBeNull();
    expect(text('h1')).toBe('La factura electrónica rechaza CUIT con guiones');
    expect(text('.t-head .crumbs')).toBe('#12FACTFacturación/Distribuidora Paraná Sur');
    expect(text('.actions app-status-badge')).toBe('En progreso');
    expect(text('.actions .assignee button')).toContain('Lucía Ferreyra');
    expect(get('app-ticket-reply textarea')).not.toBeNull();
    expect(TestBed.inject(Title).getTitle()).toBe('#12 · TicketDesk');
  });

  for (const [role, status, visible] of [
    ['Tecnico', 'Cerrado', true],
    ['Admin', 'EnEspera', true],
    ['Cliente', 'Abierto', true],
    ['Cliente', 'EnProgreso', false],
    ['Cliente', 'Resuelto', false],
  ] as const) {
    it(`"Editar" para ${role} con el ticket ${status}: ${visible ? 'está' : 'no está'}`, async () => {
      TestBed.overrideProvider(AuthService, { useValue: { role: () => role } });
      const { get, answer } = await render('/tickets/12?view=waiting');
      await answer(detail({ status }));
      const link = get('.actions a.btn');
      expect(link?.textContent?.trim() ?? null).toBe(visible ? 'Editar' : null);
      if (visible) expect(link?.getAttribute('href')).toBe('/tickets/12/editar?view=waiting');
    });
  }

  it('muestra las propiedades, y "Sin asignar" si no hay técnico', async () => {
    const { props, text, answer } = await render();
    await answer(detail({ assignedToId: null, assignedToName: null }));
    expect(props()).toEqual([
      'Prioridad: Crítica',
      'Sin respuesta al cliente: 12 min de 1 h',
      'Abierto por: Pablo Giménez',
      'Creado: 18/01 09:41',
    ]);
    expect(text('.actions .assignee button')).toBe('?Sin asignar');
  });

  for (const status of ['Resuelto', 'Cerrado'] as const) {
    it(`en ${status}, la celda de espera pasa a "Actualizado" con la fecha`, async () => {
      const { get, props, answer } = await render();
      await answer(detail({ status, waitingMinutes: null }));
      expect(props()[1]).toBe('Actualizado: 18/01 10:31');
      expect(get('.props time')?.getAttribute('datetime')).toBe(detail().updatedAt);
    });
  }

  for (const part of ['ticket', 'comments'] as const) {
    it(`404 de ${part}: "no encontrado", sin distinguir ajeno de inexistente`, async () => {
      const { get, text, fail } = await render();
      await fail(part, 404);
      expect(get('.empty')?.getAttribute('role')).toBe('status');
      expect(text('.empty h1')).toBe('No encontramos este ticket');
      expect(text('.empty p')).toBe('Puede que se haya eliminado o que no tengas acceso.');
      expect(text('.empty a')).toBe('Volver a la bandeja');
      expect(get('.empty a')?.getAttribute('href')).toBe('/tickets');
      expect(get('article')).toBeNull();
    });

    it(`si falla ${part} muestra el error completo; "Reintentar" pide todo y enfoca el título`, async () => {
      const { el, get, text, answer, fail, stable } = await render();
      document.body.appendChild(el);
      await fail(part, 500);
      expect(text('[role="alert"] b')).toBe('No pudimos cargar el ticket');
      expect(text('[role="alert"] span')).toBe('Falló.');
      expect(get('.props, app-ticket-thread')).toBeNull();

      get('[role="alert"] button')!.focus();
      get('[role="alert"] button')!.click();
      await stable();
      expect(calls).toHaveLength(2);
      expect(document.activeElement).toBe(get('h1'));
      await answer();
      expect(document.activeElement).toBe(get('h1'));
      el.remove();
    });
  }

  it('al cambiar el id recarga, y la respuesta vieja no aparece', async () => {
    const { get, text, answer, go } = await render();
    await answer();
    await go('/tickets/13');
    expect(calls.map((c) => c.id)).toEqual([12, 13]);
    expect(get('.props, app-ticket-thread, .trail')).toBeNull();
    expect(text('h1')).toBe('Ticket #13');

    await go('/tickets/14');
    expect(calls[1].ticket.observed).toBe(false);
    await answer(detail({ id: 13, title: 'El viejo' }), [], calls[1]);
    expect(text('h1')).toBe('Ticket #14');
    await answer(detail({ id: 14, title: 'El nuevo' }));
    expect(text('h1')).toBe('El nuevo');
  });

  it('si el padre cambia el id, no quedan los datos anteriores mientras carga', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...providers] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    calls[0].ticket.next(detail());
    calls[0].ticket.complete();
    calls[0].comments.next([]);
    calls[0].comments.complete();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.props')).not.toBeNull();

    fixture.componentInstance.id.set(13);
    fixture.detectChanges();
    expect(calls.map((c) => c.id)).toEqual([12, 13]);
    expect(el.querySelector('.props')).toBeNull();
    expect(el.textContent).not.toContain('CUIT');
  });

  for (const preview of [false, true]) {
    const tag = preview ? 'h2' : 'h1';
    it(`"Reintentar" que termina en 404 deja el foco en el ${tag} del "no encontrado"`, async () => {
      TestBed.configureTestingModule({ providers: [provideRouter([]), ...providers] });
      const fixture = TestBed.createComponent(TicketDetailComponent);
      fixture.componentRef.setInput('id', 12);
      fixture.componentRef.setInput('preview', preview);
      const el = fixture.nativeElement as HTMLElement;
      document.body.appendChild(el);
      await fixture.whenStable();
      calls[0].ticket.error(new ApiError(500, 'Falló.'));
      await fixture.whenStable();

      el.querySelector<HTMLElement>('[role="alert"] button')!.focus();
      el.querySelector<HTMLElement>('[role="alert"] button')!.click();
      await fixture.whenStable();
      calls[1].ticket.error(new ApiError(404, 'No está.'));
      await fixture.whenStable();

      expect(document.activeElement).toBe(el.querySelector(`.empty ${tag}`));
      el.remove();
    });
  }

  it('un 404 al cargar, sin reintentar, no mueve el foco', async () => {
    const { el, fail } = await render();
    document.body.appendChild(el);
    await fail('ticket', 404);
    expect(document.activeElement).toBe(document.body);
    el.remove();
  });

  // El Cliente no tiene "Asignados a mí": la URL se ignora para el nombre y se conserva al volver.
  for (const url of ['/tickets/12', '/tickets/12?view=mine']) {
    it(`migas de un Cliente en ${url}: "Abiertos"`, async () => {
      TestBed.overrideProvider(AuthService, { useValue: { role: () => 'Cliente' } });
      const { get, text, answer } = await render(url);
      await answer();
      expect(text('.trail a')).toBe('Abiertos');
      expect(get('.trail a')?.getAttribute('href')).toBe(url.replace('/12', ''));
    });
  }

  for (const [url, label] of [
    ['/tickets/12?status=todos', 'Tickets'],
    ['/tickets/12?status=Resuelto&systemId=4', 'Tickets'],
    ['/tickets/12?status=Resuelto&systemId=1', 'Facturación'],
  ]) {
    it(`migas en ${url}: el mismo título que el listado`, async () => {
      const { text, answer } = await render(url);
      await answer();
      expect(text('.trail a')).toBe(label);
    });
  }

  for (const [url, ticket, label, href] of [
    ['/tickets/12', detail(), 'Activos del equipo', '/tickets'],
    ['/tickets/12?view=mine', detail(), 'Asignados a mí', '/tickets?view=mine'],
    ['/tickets/12?systemId=1', detail(), 'Facturación', '/tickets?systemId=1'],
    // Otro sistema no se puede nombrar, pero el filtro se conserva.
    ['/tickets/12?systemId=4', detail(), 'Activos del equipo', '/tickets?systemId=4'],
    [
      '/tickets/12?view=overdue&priority=Alta&systemId=1&q=cuit&sort=newest&page=2',
      detail(),
      'Vencidos',
      '/tickets?view=overdue&priority=Alta&systemId=1&q=cuit&sort=newest&page=2',
    ],
  ] as const) {
    it(`migas en ${url}: vuelven a la vista de origen`, async () => {
      const { get, text, answer } = await render(url);
      await answer(ticket);
      expect(text('.trail a')).toBe(label);
      expect(get('.trail a')?.getAttribute('href')).toBe(href);
      expect(text('.trail .crumbs')).toBe(`${label}/#12`);
    });
  }

  it('para el Cliente, el botón del "no encontrado" vuelve a sus tickets', async () => {
    TestBed.overrideProvider(AuthService, { useValue: { role: () => 'Cliente' } });
    const { text, fail } = await render();
    await fail('ticket', 404);
    expect(text('.empty a')).toBe('Volver a mis tickets');
  });

  async function reply(view: Awaited<ReturnType<typeof render>>) {
    const area = view.get('textarea') as HTMLTextAreaElement;
    area.value = 'Ya está';
    area.dispatchEvent(new Event('input'));
    view.get('app-ticket-reply .btn-primary')!.click();
    await view.stable();
    return area;
  }

  it('comentar recarga en segundo plano y agrega a la actividad, sin desmontar nada', async () => {
    const view = await render();
    await view.answer(detail(), [comment()]);
    const thread = view.get('app-ticket-thread');
    const area = await reply(view);
    expect(calls).toHaveLength(2);
    expect(view.get('[aria-busy]')).toBeNull();
    area.value = 'Sigo escribiendo';
    area.dispatchEvent(new Event('input'));
    area.focus();
    await view.answer(detail({ rowVersion: 'BBB' }), [
      comment(),
      comment({ id: 2, body: 'Ya está' }),
    ]);
    expect(view.el.querySelectorAll('.msg')).toHaveLength(3);
    expect(view.get('app-ticket-thread')).toBe(thread);
    expect(view.get('textarea')).toBe(area);
    expect(area.value).toBe('Sigo escribiendo');
  });

  it('si la recarga falla queda lo que había, con aviso y "Reintentar"', async () => {
    const view = await render();
    await view.answer(detail(), [comment()]);
    await reply(view);
    await view.fail('ticket', 500);
    expect(view.text('.failed b')).toBe('No pudimos actualizar el ticket');
    expect(view.el.querySelectorAll('.msg')).toHaveLength(2);
    view.get('.failed button')!.click();
    await view.stable();
    expect(calls).toHaveLength(3);
    await view.answer();
    expect(view.get('.failed')).toBeNull();
  });

  it('al cambiar de ticket se descarta el borrador y la recarga pendiente', async () => {
    const view = await render();
    await view.answer();
    await reply(view);
    const area = view.get('textarea') as HTMLTextAreaElement;
    area.value = 'Borrador';
    area.dispatchEvent(new Event('input'));
    await view.go('/tickets/13');
    expect(calls[1].ticket.observed).toBe(false);
    await view.answer(detail({ id: 13 }));
    expect((view.get('textarea') as HTMLTextAreaElement).value).toBe('');
  });

  it('lo que confirma una acción se ve antes de la recarga; el foco no queda en el aire', async () => {
    const view = await render();
    document.body.appendChild(view.el);
    await view.answer();
    const resolve = () =>
      Array.from(view.el.querySelectorAll<HTMLElement>('.actions button')).find(
        (b) => b.textContent!.trim() === 'Marcar resuelto',
      );
    resolve()!.focus();
    resolve()!.click();
    await view.stable();
    expect(view.text('.actions app-status-badge')).toBe('Resuelto');
    expect(resolve()).toBeUndefined();
    expect(document.activeElement).toBe(view.get('h1'));
    expect(calls).toHaveLength(2);
    await view.answer(detail({ status: 'Resuelto' }));
    expect(view.text('.props dt')).toBe('Prioridad');
    view.el.remove();
  });

  // El control usado desaparece recién cuando llega la recarga (o el 404).
  for (const preview of [false, true]) {
    const where = preview ? 'vista previa' : 'página';
    const tag = preview ? 'h2' : 'h1';

    async function loaded() {
      TestBed.configureTestingModule({ providers: [provideRouter([]), ...providers] });
      const fixture = TestBed.createComponent(TicketDetailComponent);
      fixture.componentRef.setInput('id', 12);
      fixture.componentRef.setInput('preview', preview);
      const el = fixture.nativeElement as HTMLElement;
      document.body.appendChild(el);
      await fixture.whenStable();
      const settle = async (ticket: TicketDetail | number) => {
        const call = calls.at(-1)!;
        if (typeof ticket === 'number') call.ticket.error(new ApiError(ticket, 'No.'));
        else {
          call.ticket.next(ticket);
          call.ticket.complete();
          call.comments.next([]);
          call.comments.complete();
        }
        await fixture.whenStable();
      };
      await settle(detail());
      const button = (label: string) =>
        Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.trim() === label)!;
      const press = async (label: string) => {
        button(label).focus();
        button(label).click();
        await fixture.whenStable();
      };
      const write = async (value: string) => {
        const area = el.querySelector('textarea')!;
        area.value = value;
        area.dispatchEvent(new Event('input'));
        await fixture.whenStable();
      };
      return { el, settle, button, press, write };
    }

    for (const [action, status, label] of [
      ['cambiar el estado', 400, 'Marcar resuelto'],
      ['responder', 409, 'Responder'],
    ] as const) {
      for (const [what, reload] of [
        ['que otro cerró', detail({ status: 'Cerrado' })],
        ['borrado', 404],
      ] as const) {
        it(`${where}: ${action} en un ticket ${what} deja el foco en el encabezado`, async () => {
          const view = await loaded();
          const fails = throwError(() => new ApiError(status, 'No.'));
          if (label === 'Responder') vi.spyOn(tickets, 'addComment').mockReturnValueOnce(fails);
          else vi.spyOn(tickets, 'changeStatus').mockReturnValueOnce(fails);
          await view.write('Sin enviar');
          await view.press(label);
          expect(document.activeElement).toBe(view.button(label));
          await view.settle(reload);
          const heading = view.el.querySelector(reload === 404 ? `.empty ${tag}` : tag);
          expect(document.activeElement).toBe(heading);
          if (reload !== 404) expect(view.el.querySelector('textarea')!.value).toBe('Sin enviar');
          view.el.remove();
        });
      }
    }

    it(`${where}: la recarga no le quita el foco a quien ya se movió`, async () => {
      const view = await loaded();
      vi.spyOn(tickets, 'changeStatus').mockReturnValueOnce(
        throwError(() => new ApiError(400, 'No.')),
      );
      await view.press('Marcar resuelto');
      const other = document.body.appendChild(document.createElement('button'));
      other.focus();
      await view.settle(detail({ status: 'Cerrado' }));
      expect(document.activeElement).toBe(other);
      other.remove();
      view.el.remove();
    });
  }

  it('con respuesta inmediata, lo escrito en un ticket no aparece en otro', async () => {
    TestBed.overrideProvider(TicketsService, {
      useValue: {
        ...tickets,
        get: (id: number) => of(detail({ id })),
        comments: () => of([]),
      },
    });
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const area = el.querySelector('textarea')!;
    const actions = el.querySelector('app-ticket-actions');
    area.value = 'Solo para el 12';
    area.dispatchEvent(new Event('input'));

    fixture.componentInstance.id.set(13);
    await fixture.whenStable();
    expect(el.querySelector('.mono')?.textContent).toBe('#13');
    expect(el.querySelector('textarea')!.value).toBe('');
    expect(el.querySelector('app-ticket-actions')).not.toBe(actions);
  });

  it('como vista previa conserva las acciones y la respuesta', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...providers] });
    const fixture = TestBed.createComponent(TicketDetailComponent);
    fixture.componentRef.setInput('id', 12);
    fixture.componentRef.setInput('preview', true);
    TestBed.tick();
    calls[0].ticket.next(detail());
    calls[0].ticket.complete();
    calls[0].comments.next([]);
    calls[0].comments.complete();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-ticket-actions button')).not.toBeNull();
    expect(el.querySelector('app-ticket-reply textarea')).not.toBeNull();
  });

  it('como vista previa no tiene migas, usa h2 y no cambia el título de la pestaña', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...providers] });
    TestBed.inject(Title).setTitle('Bandeja · TicketDesk');
    const fixture = TestBed.createComponent(TicketDetailComponent);
    fixture.componentRef.setInput('id', 12);
    fixture.componentRef.setInput('preview', true);
    TestBed.tick();
    calls[0].ticket.next(detail());
    calls[0].ticket.complete();
    calls[0].comments.next([]);
    calls[0].comments.complete();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1, .trail, app-ticket-aside, .detail')).toBeNull();
    expect(el.querySelector('h2')?.textContent).toContain('CUIT');
    expect(el.classList.contains('preview')).toBe(true);
    expect(TestBed.inject(Title).getTitle()).toBe('Bandeja · TicketDesk');
  });

  for (const preview of [false, true]) {
    it(`la conversación ${preview ? 'se enfoca en la vista previa' : 'no suma un Tab en la página'}`, async () => {
      TestBed.configureTestingModule({ providers: [provideRouter([]), ...providers] });
      const fixture = TestBed.createComponent(TicketDetailComponent);
      fixture.componentRef.setInput('id', 12);
      fixture.componentRef.setInput('preview', preview);
      TestBed.tick();
      calls[0].ticket.next(detail());
      calls[0].ticket.complete();
      calls[0].comments.next([]);
      calls[0].comments.complete();
      await fixture.whenStable();
      const thread = (fixture.nativeElement as HTMLElement).querySelector('app-ticket-thread')!;

      expect(thread.getAttribute('tabindex')).toBe(preview ? '0' : null);
      expect(thread.getAttribute('role')).toBe(preview ? 'region' : null);
      expect(thread.getAttribute('aria-label')).toBe(preview ? 'Conversación' : null);
    });
  }
});
