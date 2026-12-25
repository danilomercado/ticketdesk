import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';
import { dayTime, duration, fullDateTime } from '../../shared/dates';
import { PriorityTagComponent, StatusBadgeComponent } from '../../shared/ticket-badges.component';
import { TICKET_PRIORITY, TicketStatus } from '../../shared/ticket-meta';
import { TicketDetail, TicketListItem } from './ticket.model';
import { TicketsService } from './tickets.service';

/** Columna de datos del detalle. */
@Component({
  selector: 'app-ticket-aside',
  imports: [PriorityTagComponent, RouterLink, StatusBadgeComponent],
  templateUrl: './ticket-aside.component.html',
  styleUrl: './ticket-aside.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketAsideComponent {
  private readonly tickets = inject(TicketsService);
  readonly ticket = input.required<TicketDetail>();

  protected readonly respondIn = computed(() => {
    const { slaMinutes, priority } = this.ticket();
    return `${duration(slaMinutes)} (SLA ${TICKET_PRIORITY[priority].label.toLowerCase()})`;
  });
  // El alta es la primera línea; su registro en el historial no cambia de estado.
  protected readonly path = computed((): { at: string; status: TicketStatus }[] => {
    const { createdAt, history } = this.ticket();
    const changes = history.filter((change) => change.from !== change.to);
    return [
      { at: createdAt, status: 'Abierto' },
      ...changes.map((change) => ({ at: change.changedAt, status: change.to })),
    ];
  });
  // Los dos más recientes. Es un extra: si falla, la sección no aparece y la pantalla sigue.
  protected readonly related = toSignal(
    toObservable(this.ticket).pipe(
      // Recargar el mismo ticket no vacía ni vuelve a pedir la sección.
      distinctUntilChanged((a, b) => a.id === b.id && a.company === b.company),
      switchMap(({ id, company }) => {
        const none: TicketListItem[] = [];
        if (!company) return of(none);
        // q también busca en los títulos: se filtra por empresa idéntica.
        return this.tickets.list({ q: company, sort: 'newest', pageSize: 50 }).pipe(
          map(({ items }) => items.filter((t) => t.company === company && t.id !== id).slice(0, 2)),
          catchError(() => of(none)),
          startWith(none),
        );
      }),
    ),
    { initialValue: [] },
  );

  protected readonly dayTime = dayTime;
  protected readonly fullDateTime = fullDateTime;
}
