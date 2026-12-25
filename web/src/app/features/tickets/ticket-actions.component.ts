import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LucideDynamicIcon, LucideTriangleAlert } from '@lucide/angular';
import { Observable } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/http/api-error';
import { ConfirmDialogComponent } from '../../shared/confirm-dialog.component';
import { initials } from '../../shared/initials';
import { MenuOption, OptionMenuComponent } from '../../shared/option-menu.component';
import { StatusBadgeComponent } from '../../shared/ticket-badges.component';
import { nextStatuses, TICKET_STATUS, TicketStatus } from '../../shared/ticket-meta';
import { ToastService } from '../../shared/toast.service';
import { AssignableUser, TicketDetail } from './ticket.model';
import { TicketsService } from './tickets.service';

const CHANGED = 'El ticket cambió mientras tanto. Ya ves la última versión.';

/** Estado, asignado y "Marcar resuelto" de la cabecera del detalle. */
@Component({
  selector: 'app-ticket-actions',
  imports: [ConfirmDialogComponent, LucideDynamicIcon, OptionMenuComponent, StatusBadgeComponent],
  templateUrl: './ticket-actions.component.html',
  styleUrl: './ticket-actions.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketActionsComponent {
  private readonly tickets = inject(TicketsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly toasts = inject(ToastService);
  private readonly auth = inject(AuthService);
  private readonly role = this.auth.role();
  private readonly closeDialog = viewChild.required(ConfirmDialogComponent);
  private readonly statusMenu = viewChild<OptionMenuComponent<TicketStatus>>('statusMenu');

  readonly ticket = input.required<TicketDetail>();
  /** Con el ticket que confirmó la API; sin él, lo que se ve quedó viejo y hay que recargar. */
  readonly changed = output<TicketDetail | undefined>();

  protected readonly staff = this.role !== 'Cliente';
  /** Con un cambio en curso no se pide otro. */
  protected readonly busy = signal(false);
  protected readonly failure = signal<string | null>(null);
  private readonly users = signal<AssignableUser[] | null>(null);
  protected readonly loadingUsers = signal(false);
  protected readonly usersFailed = signal(false);

  private readonly next = computed(() => nextStatuses(this.ticket().status, this.role));
  protected readonly statuses = computed(() =>
    this.next().map((value): MenuOption<TicketStatus> => ({ value, ...TICKET_STATUS[value] })),
  );
  protected readonly statusLabel = computed(
    () => `Estado: ${TICKET_STATUS[this.ticket().status].label}`,
  );
  protected readonly canResolve = computed(() => this.staff && this.next().includes('Resuelto'));
  protected readonly assignees = computed((): MenuOption<number | null>[] => {
    const users = this.users();
    if (!users) return [];
    const { assignedToId: id, assignedToName: name } = this.ticket();
    // El asignado actual puede estar inactivo y no venir en la lista.
    const all =
      id === null || users.some((u) => u.id === id) ? users : [...users, { id, name: name! }];
    return [
      { value: null, label: 'Sin asignar' },
      ...all.map((u) => ({ value: u.id, label: u.name, initials: initials(u.name) })),
    ];
  });

  /** El atajo A: no hace nada si ya es mío, está cerrado o no soy del equipo. */
  assignToMe(): void {
    const me = this.auth.user()?.id;
    const { assignedToId, status } = this.ticket();
    if (!this.staff || me === undefined || assignedToId === me || status === 'Cerrado') return;
    this.assign(me);
  }

  /** El atajo E: sin transiciones no hay menú. */
  openStatus(): void {
    this.statusMenu()?.show();
  }

  protected loadAssignees(): void {
    if (this.loadingUsers()) return;
    this.loadingUsers.set(true);
    this.usersFailed.set(false);
    this.tickets
      .assignees()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (users) => {
          this.users.set(users);
          this.loadingUsers.set(false);
        },
        error: () => {
          this.usersFailed.set(true);
          this.loadingUsers.set(false);
        },
      });
  }

  protected pickStatus(status: TicketStatus): void {
    // Cerrado es final: se confirma.
    if (status === 'Cerrado') this.closeDialog().open();
    else this.changeStatus(status);
  }

  protected changeStatus(status: TicketStatus): void {
    const { id } = this.ticket();
    this.apply(
      () => this.tickets.changeStatus(id, status),
      () => `Ticket #${id}: ${TICKET_STATUS[status].label}`,
      `No se pudo cambiar el estado de #${id}.`,
    );
  }

  protected assign(userId: number | null): void {
    const { id } = this.ticket();
    this.apply(
      () => this.tickets.assign(id, userId),
      ({ assignedToName: name }) => `Ticket #${id} ${name ? `asignado a ${name}` : 'sin asignar'}`,
      `No se pudo cambiar el asignado de #${id}.`,
    );
  }

  // Sin takeUntilDestroyed: irse de la pantalla no cancela un cambio ya pedido.
  private apply(
    request: () => Observable<TicketDetail>,
    success: (ticket: TicketDetail) => string,
    lost: string,
  ): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.failure.set(null);
    request().subscribe({
      next: (ticket) => {
        this.toasts.show(success(ticket));
        this.done(null, lost, ticket);
      },
      error: ({ status, message }: ApiError) => {
        // Los textos de estos códigos nombran estados como los guarda la API.
        // 403: un Cliente con un estado viejo pide un cambio que ya no le corresponde.
        const outdated = [400, 403, 404, 409].includes(status);
        this.done(outdated ? CHANGED : message, lost, undefined, outdated);
      },
    });
  }

  private done(failure: string | null, lost: string, ticket?: TicketDetail, reload = true): void {
    // Ya se pasó a otro ticket: acá no se toca nada; un fallo se avisa aparte.
    if (this.destroyRef.destroyed) {
      if (failure) this.toasts.showError(lost);
      return;
    }
    this.busy.set(false);
    this.failure.set(failure);
    if (reload) this.changed.emit(ticket);
  }

  protected readonly initials = initials;
  protected readonly alertIcon = LucideTriangleAlert;
}
