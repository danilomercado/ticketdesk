import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { catchError, distinctUntilChanged, map, of, startWith, switchMap } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/http/api-error';
import { ConfirmDialogComponent } from '../../shared/confirm-dialog.component';
import { dayTime, duration, fullDateTime } from '../../shared/dates';
import { PriorityTagComponent, StatusBadgeComponent } from '../../shared/ticket-badges.component';
import { TICKET_PRIORITY, TicketStatus } from '../../shared/ticket-meta';
import { ToastService } from '../../shared/toast.service';
import { TicketDetail, TicketListItem } from './ticket.model';
import { TicketsService } from './tickets.service';

/** Columna de datos del detalle. */
@Component({
  selector: 'app-ticket-aside',
  imports: [ConfirmDialogComponent, PriorityTagComponent, RouterLink, StatusBadgeComponent],
  templateUrl: './ticket-aside.component.html',
  styleUrl: './ticket-aside.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketAsideComponent {
  private readonly tickets = inject(TicketsService);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  readonly ticket = input.required<TicketDetail>();
  /** Cuántos comentarios se irían con el ticket. */
  readonly comments = input.required<number>();
  /** El ticket ya no está: el detalle se vuelve a pedir. */
  readonly gone = output<void>();

  // La API es la que manda: borrar lleva su propio [Authorize].
  protected readonly admin = inject(AuthService).role() === 'Admin';
  protected readonly deleting = signal(false);
  protected readonly failure = signal<string | null>(null);
  protected readonly warning = computed(() => {
    const count = this.comments();
    const lost = count === 1 ? 'Se borra también su comentario. ' : '';
    const many = count > 1 ? `Se borran también sus ${count} comentarios. ` : '';
    return `${lost}${many}No se puede deshacer.`;
  });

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

  protected remove(): void {
    if (this.deleting()) return;
    this.deleting.set(true);
    this.failure.set(null);
    const { id } = this.ticket();
    this.tickets.delete(id).subscribe({
      next: () => {
        this.toasts.show(`Ticket #${id} eliminado`);
        if (this.destroyRef.destroyed) return;
        // A la bandeja con sus filtros; "Atrás" no vuelve al ticket borrado.
        void this.router.navigate(['/tickets'], {
          queryParamsHandling: 'preserve',
          replaceUrl: true,
        });
      },
      error: ({ status, message }: ApiError) => {
        if (this.destroyRef.destroyed) {
          this.toasts.showError(`No se pudo eliminar el ticket #${id}.`);
          return;
        }
        this.deleting.set(false);
        this.failure.set(message);
        if (status === 404) this.gone.emit();
      },
    });
  }

  protected readonly dayTime = dayTime;
  protected readonly fullDateTime = fullDateTime;
}
