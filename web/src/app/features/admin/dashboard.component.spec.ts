import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { ApiError } from '../../core/http/api-error';
import { TicketListItem } from '../tickets/ticket.model';
import { DashboardComponent } from './dashboard.component';
import { DashboardService, DashboardSummary, Period } from './dashboard.service';

const ticket = (id: number): TicketListItem => ({
  id,
  title: `Ticket ${id}`,
  status: 'Abierto',
  priority: 'Alta',
  systemCode: 'STK',
  systemName: 'Stock y depósitos',
  company: 'Transportes Ribera',
  createdByName: 'Marta Ríos',
  assignedToId: null,
  assignedToName: null,
  createdAt: '2026-01-05T12:00:00Z',
  updatedAt: '2026-01-05T12:00:00Z',
  lastReplyAt: null,
  waitingMinutes: 500,
  slaMinutes: 120,
});

const summary = (patch: Partial<DashboardSummary> = {}): DashboardSummary => ({
  generatedAt: '2026-01-10T12:00:00Z',
  days: 30,
  overdue: {
    count: 3,
    byPriority: [
      { priority: 'Critica', count: 2 },
      { priority: 'Alta', count: 1 },
      { priority: 'Media', count: 0 },
      { priority: 'Baja', count: 0 },
    ],
    items: [ticket(7), ticket(8)],
  },
  unassigned: {
    count: 3,
    oldestCreatedAt: '2026-01-07T12:00:00Z',
    abierto: 3,
    enProgreso: 0,
    enEspera: 0,
  },
  medianFirstResponseMinutes: 38,
  resolved: 42,
  reopened: 2,
  systems: [
    {
      systemId: 1,
      code: 'FACT',
      name: 'Facturación',
      abierto: 2,
      enProgreso: 1,
      enEspera: 0,
      resuelto: 5,
    },
    {
      systemId: 2,
      code: 'TES',
      name: 'Tesorería',
      abierto: 0,
      enProgreso: 3,
      enEspera: 0,
      resuelto: 0,
    },
  ],
  load: [{ id: 4, name: 'Lucía Ferreyra', abierto: 1, enProgreso: 3, enEspera: 1 }],
  ...patch,
});

@Component({ template: '' })
class Blank {}

describe('DashboardComponent', () => {
  let calls: { days: Period; reply: Subject<DashboardSummary> }[];
  const service = {
    summary: (days: Period) => {
      const reply = new Subject<DashboardSummary>();
      calls.push({ days, reply });
      return reply;
    },
  };

  async function render(url = '/admin/tablero') {
    calls = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'admin/tablero', component: DashboardComponent },
          { path: 'tickets', component: Blank },
          { path: 'tickets/:id', component: Blank },
        ]),
        { provide: DashboardService, useValue: service },
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    const el = harness.routeNativeElement!;
    const stable = () => harness.fixture.whenStable();
    const answer = async (data: DashboardSummary = summary()) => {
      calls.at(-1)!.reply.next(data);
      await stable();
    };
    const router = TestBed.inject(Router);
    const texts = (selector: string) =>
      Array.from(el.querySelectorAll(selector), (node) =>
        node.textContent!.replace(/\s+/g, ' ').trim(),
      );
    const choose = async (value: string) => {
      const select = el.querySelector<HTMLSelectElement>('#period')!;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await stable();
    };
    return { el, stable, answer, router, texts, choose };
  }

  it('muestra carga, los indicadores y la hora de actualización', async () => {
    const { el, answer, texts } = await render();
    expect(el.querySelector('[aria-busy="true"]')).not.toBeNull();

    await answer();

    const hours = String(new Date('2026-01-10T12:00:00Z').getHours()).padStart(2, '0');
    expect(texts('.page-head p')).toEqual([`Cómo está la cola ahora. Actualizado ${hours}:00.`]);
    expect(texts('.kpi')).toEqual([
      'Vencidos sin respuesta32 críticos, 1 alta',
      'Sin asignar3El más viejo hace 3 días',
      'Primera respuesta, mediana38 minMeta: menos de 1 h',
      'Resueltos en 30 días42Reabiertos: 2',
    ]);
    expect(el.querySelector('.kpi')!.classList).toContain('is-late');
  });

  it('sin vencidos, sin sin asignar y sin mediana no hay rojo ni números inventados', async () => {
    const { el, answer, texts } = await render();

    await answer(
      summary({
        overdue: { count: 0, byPriority: [], items: [] },
        unassigned: {
          count: 0,
          oldestCreatedAt: null,
          abierto: 0,
          enProgreso: 0,
          enEspera: 0,
        },
        medianFirstResponseMinutes: null,
      }),
    );

    expect(texts('.kpi').slice(0, 3)).toEqual([
      'Vencidos sin respuesta0Ninguno',
      'Sin asignar0Ninguno',
      'Primera respuesta, medianaSin datosMeta: menos de 1 h',
    ]);
    expect(el.querySelector('.kpi.is-late')).toBeNull();
  });

  it('escribe un solo vencido en singular', async () => {
    const { answer, texts } = await render();

    await answer(
      summary({
        overdue: { count: 1, byPriority: [{ priority: 'Critica', count: 1 }], items: [] },
      }),
    );

    expect(texts('.kpi .delta')[0]).toBe('1 crítico');
  });

  it('lee el período de la URL e ignora uno inválido', async () => {
    await render('/admin/tablero?days=7');
    expect(calls.map((call) => call.days)).toEqual([7]);

    TestBed.resetTestingModule();
    await render('/admin/tablero?days=90');
    expect(calls.map((call) => call.days)).toEqual([30]);
  });

  it('al cambiar de período escribe la URL y sigue mostrando lo anterior', async () => {
    const { el, answer, choose, router, texts } = await render();
    await answer();

    await choose('7');

    expect(router.url).toBe('/admin/tablero?days=7');
    expect(calls.at(-1)!.days).toBe(7);
    expect(el.querySelector('[aria-busy="true"]')).toBeNull();
    expect(texts('.kpi dt')[3]).toBe('Resueltos en 30 días');
    await answer(summary({ days: 7, resolved: 4 }));
    expect(texts('.kpi')[3]).toBe('Resueltos en 7 días4Reabiertos: 2');

    await choose('30');
    expect(router.url).toBe('/admin/tablero');
  });

  it('un error se puede reintentar', async () => {
    const { el, stable, answer } = await render();
    calls[0].reply.error(new ApiError(500, 'Falló el servidor.'));
    await stable();
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('Falló el servidor.');

    el.querySelector<HTMLButtonElement>('.alert .btn')!.click();
    await stable();

    expect(calls.length).toBe(2);
    expect(el.querySelector('[aria-busy="true"]')).not.toBeNull();
    await answer();
    expect(el.querySelector('.kpis')).not.toBeNull();
  });

  it('arma la matriz con totales, intensidad y encabezados', async () => {
    const { el, answer, texts } = await render();

    await answer();

    expect(texts('.matrix thead th[scope="col"]')).toEqual([
      'Sistema',
      'Abierto',
      'En progreso',
      'En espera',
      'Resuelto',
      'Total',
    ]);
    expect(texts('.matrix tbody th[scope="row"]')).toEqual(['Facturación', 'Tesorería']);
    expect(texts('.matrix tbody tr:first-child td')).toEqual(['2', '1', '0', '5', '8']);
    expect(texts('.matrix tfoot td')).toEqual(['2', '4', '0', '5', '11']);
    expect(
      Array.from(el.querySelectorAll('.matrix tbody tr:first-child [data-h]'), (node) =>
        node.getAttribute('data-h'),
      ),
    ).toEqual(['2', '1', '0', '3']);
  });

  it('solo las celdas con tickets son links, con nombre accesible y filtro', async () => {
    const { el, answer, stable, router } = await render();
    await answer();
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.matrix a'));

    expect(
      links.map((link) => [link.getAttribute('aria-label'), link.getAttribute('href')]),
    ).toEqual([
      ['Facturación, Abierto: 2', '/tickets?status=Abierto&systemId=1'],
      ['Facturación, En progreso: 1', '/tickets?status=EnProgreso&systemId=1'],
      ['Facturación, Resuelto: 5', '/tickets?view=resolved&systemId=1'],
      ['Tesorería, En progreso: 3', '/tickets?status=EnProgreso&systemId=2'],
    ]);

    links[0].click();
    await stable();
    expect(router.url).toBe('/tickets?status=Abierto&systemId=1');
  });

  it('sin tickets en la matriz lo dice', async () => {
    const { el, answer } = await render();

    await answer(summary({ systems: [] }));

    expect(el.querySelector('.matrix')).toBeNull();
    expect(el.textContent).toContain('No hay tickets activos ni resueltos en el período.');
  });

  it('lista los vencidos, abre el ticket y lleva a la bandeja', async () => {
    const { el, answer, stable, router } = await render();
    await answer();

    const rows = el.querySelectorAll<HTMLElement>('app-ticket-row');
    expect(rows.length).toBe(2);
    expect(el.querySelector('a.end')!.getAttribute('href')).toBe('/tickets?view=overdue');

    rows[1].click();
    await stable();
    expect(router.url).toBe('/tickets/8');
  });

  it('Enter abre el ticket vencido', async () => {
    const { el, answer, stable, router } = await render();
    await answer();

    el.querySelector('app-ticket-row')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter' }),
    );
    await stable();

    expect(router.url).toBe('/tickets/7');
  });

  it('sin vencidos lo dice', async () => {
    const { el, answer } = await render();

    await answer(summary({ overdue: { count: 0, byPriority: [], items: [] } }));

    expect(el.querySelector('app-ticket-row')).toBeNull();
    expect(el.textContent).toContain('No hay tickets vencidos');
  });

  it('dibuja la carga a 10 % por ticket, con los números en texto y "Sin asignar"', async () => {
    const { el, answer, texts } = await render();

    await answer();

    expect(texts('.load .r')).toEqual([
      'Lucía FerreyraAbierto 1, En progreso 3, En espera 1. Total:5',
      'Sin asignarAbierto 3, En progreso 0, En espera 0. Total:3',
    ]);
    const widths = Array.from(
      el.querySelectorAll<HTMLElement>('.load .r:first-child i'),
      (bar) => bar.style.width,
    );
    expect(widths).toEqual(['10%', '30%', '10%']);
  });

  it('si alguien pasa de 10 tickets, todas las barras usan ese máximo', async () => {
    const { el, answer } = await render();

    await answer(
      summary({ load: [{ id: 4, name: 'Lucía', abierto: 20, enProgreso: 0, enEspera: 0 }] }),
    );

    const first = Array.from(
      el.querySelectorAll<HTMLElement>('.load .r i.ab'),
      (bar) => bar.style.width,
    );
    expect(first).toEqual(['100%', '15%']);
  });

  it('los vencidos son una lista de enlaces, no un listbox', async () => {
    const { el, answer } = await render();
    await answer();

    expect(el.querySelector('[role="listbox"], [role="option"]')).toBeNull();
    expect(el.querySelectorAll('ul.overdue > li').length).toBe(2);
    const row = el.querySelector('app-ticket-row')!;
    expect(row.getAttribute('role')).toBe('link');
    expect(row.getAttribute('tabindex')).toBe('0');
    expect(row.hasAttribute('aria-selected')).toBe(false);
  });
});
