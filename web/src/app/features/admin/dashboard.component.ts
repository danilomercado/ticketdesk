import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LucideDynamicIcon, LucideRotateCw, LucideTriangleAlert } from '@lucide/angular';
import { catchError, distinctUntilChanged, map, of, startWith, Subject, switchMap } from 'rxjs';
import { toApiError } from '../../core/http/api-error';
import { clockTime, duration } from '../../shared/dates';
import { StatusBadgeComponent } from '../../shared/ticket-badges.component';
import { TICKET_STATUS, TicketPriority, TicketStatus } from '../../shared/ticket-meta';
import { TicketRowComponent } from '../tickets/ticket-row.component';
import {
  ActiveCounts,
  DashboardService,
  DashboardSummary,
  Period,
  SystemRow,
} from './dashboard.service';

type DashboardState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: DashboardSummary };

const LOADING: DashboardState = { status: 'loading' };

const COLUMNS: { status: TicketStatus; key: 'abierto' | 'enProgreso' | 'enEspera' | 'resuelto' }[] =
  [
    { status: 'Abierto', key: 'abierto' },
    { status: 'EnProgreso', key: 'enProgreso' },
    { status: 'EnEspera', key: 'enEspera' },
    { status: 'Resuelto', key: 'resuelto' },
  ];

const PRIORITY_WORDS: Record<TicketPriority, [one: string, many: string]> = {
  Critica: ['crítico', 'críticos'],
  Alta: ['alta', 'altas'],
  Media: ['media', 'medias'],
  Baja: ['baja', 'bajas'],
};

// La barra entera son 10 tickets, como en el diseño; si alguien pasa de ahí, todas se achican juntas.
const FULL_BAR = 10;

// La bandeja no filtra por período: "Resuelto" puede mostrar ahí más tickets que la celda.
const cellParams = (status: TicketStatus, systemId: number) =>
  status === 'Resuelto' ? { view: 'resolved', systemId } : { status, systemId };

const toMatrix = (systems: SystemRow[]) => {
  const rows = systems.map((system) => {
    const cells = COLUMNS.map(({ status, key }) => ({
      status,
      value: system[key],
      // La intensidad del diseño: 0, 1, 2 y 3 o más.
      heat: Math.min(system[key], 3),
      params: cellParams(status, system.systemId),
    }));
    const total = cells.reduce((sum, cell) => sum + cell.value, 0);
    return { id: system.systemId, name: system.name, cells, total };
  });
  const totals = COLUMNS.map((_, i) => rows.reduce((sum, row) => sum + row.cells[i].value, 0));
  return { rows, totals, total: totals.reduce((sum, value) => sum + value, 0) };
};

@Component({
  selector: 'app-dashboard',
  imports: [LucideDynamicIcon, RouterLink, StatusBadgeComponent, TicketRowComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardComponent {
  private readonly dashboard = inject(DashboardService);
  private readonly router = inject(Router);
  private readonly retries = new Subject<void>();
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('heading');

  // Cualquier cosa que no sea 7 es el período por defecto.
  private readonly days$ = inject(ActivatedRoute).queryParamMap.pipe(
    map((params): Period => (params.get('days') === '7' ? 7 : 30)),
    distinctUntilChanged(),
  );
  protected readonly days = toSignal(this.days$, { requireSync: true });

  // "Cargando" solo al entrar y al reintentar: al cambiar de período se sigue viendo lo anterior.
  protected readonly state = toSignal(
    this.retries.pipe(
      startWith(undefined),
      switchMap(() =>
        this.days$.pipe(
          switchMap((days) =>
            this.dashboard.summary(days).pipe(
              map((data): DashboardState => ({ status: 'ready', data })),
              catchError((error: unknown) =>
                of<DashboardState>({ status: 'error', message: toApiError(error).message }),
              ),
            ),
          ),
          startWith(LOADING),
        ),
      ),
    ),
    { initialValue: LOADING },
  );

  private readonly data = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? state.data : null;
  });
  protected readonly updatedAt = computed(() => {
    const data = this.data();
    return data ? clockTime(data.generatedAt) : null;
  });
  protected readonly breakdown = computed(() => {
    const parts = (this.data()?.overdue.byPriority ?? [])
      .filter(({ count }) => count > 0)
      .map(({ priority, count }) => `${count} ${PRIORITY_WORDS[priority][count === 1 ? 0 : 1]}`);
    return parts.join(', ') || 'Ninguno';
  });
  protected readonly oldest = computed(() => {
    const data = this.data();
    const created = data?.unassigned.oldestCreatedAt;
    if (!data || !created) return 'Ninguno';
    const minutes = Math.floor((Date.parse(data.generatedAt) - Date.parse(created)) / 60_000);
    return `El más viejo hace ${duration(Math.max(0, minutes))}`;
  });
  protected readonly median = computed(() => {
    const minutes = this.data()?.medianFirstResponseMinutes ?? null;
    return minutes === null ? 'Sin datos' : duration(minutes);
  });
  protected readonly matrix = computed(() => toMatrix(this.data()?.systems ?? []));
  protected readonly load = computed(() => {
    const data = this.data();
    if (!data) return [];
    const people: (ActiveCounts & { id: number | null; name: string })[] = [
      ...data.load,
      { ...data.unassigned, id: null, name: 'Sin asignar' },
    ];
    const rows = people.map((person) => ({
      ...person,
      total: person.abierto + person.enProgreso + person.enEspera,
    }));
    const scale = Math.max(FULL_BAR, ...rows.map((row) => row.total));
    const width = (value: number) => (value * 100) / scale;
    return rows.map((row) => ({
      ...row,
      widths: [width(row.abierto), width(row.enProgreso), width(row.enEspera)],
    }));
  });

  protected choosePeriod(value: string): void {
    void this.router.navigate([], { queryParams: { days: value === '7' ? 7 : null } });
  }

  protected openTicket(id: number): void {
    void this.router.navigate(['/tickets', id]);
  }

  protected retry(): void {
    // El botón desaparece: el foco no puede quedar en el aire.
    this.heading().nativeElement.focus();
    this.retries.next();
  }

  protected readonly columns = COLUMNS;
  protected readonly labels = COLUMNS.map(({ status }) => TICKET_STATUS[status].label);
  protected readonly legend = COLUMNS.slice(0, 3);
  protected readonly alertIcon = LucideTriangleAlert;
  protected readonly retryIcon = LucideRotateCw;
}
