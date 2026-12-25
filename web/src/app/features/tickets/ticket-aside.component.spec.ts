import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { ApiError } from '../../core/http/api-error';
import { TicketListQuery } from '../../shared/ticket-views';
import { TicketAsideComponent } from './ticket-aside.component';
import { at, detail } from './ticket-detail.fixtures';
import { TicketDetail, TicketListResponse } from './ticket.model';
import { TicketsService } from './tickets.service';

const other = (id: number, company: string | null = 'Distribuidora Paraná Sur') =>
  detail({ id, company, title: `Ticket ${id}` });

describe('TicketAsideComponent', () => {
  let calls: { query: TicketListQuery; reply: Subject<TicketListResponse> }[];
  const tickets = {
    list: (query: TicketListQuery) => {
      const reply = new Subject<TicketListResponse>();
      calls.push({ query, reply });
      return reply;
    },
  };

  beforeEach(() => (calls = []));

  async function render(ticket: TicketDetail = detail()) {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: TicketsService, useValue: tickets }],
    });
    const fixture = TestBed.createComponent(TicketAsideComponent);
    fixture.componentRef.setInput('ticket', ticket);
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
});
