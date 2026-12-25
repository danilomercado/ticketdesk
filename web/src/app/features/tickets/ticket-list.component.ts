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
import {
  LucideChevronDown,
  LucideChevronLeft,
  LucideChevronRight,
  LucideDynamicIcon,
  LucideFunnel,
  LucideInbox,
  LucideRotateCw,
  LucideSearch,
  LucideTriangleAlert,
} from '@lucide/angular';
import { catchError, combineLatest, map, of, startWith, Subject, switchMap } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { toApiError } from '../../core/http/api-error';
import { parseTicketFilter, TICKET_VIEWS, toListQuery } from '../../shared/ticket-views';
import { TicketRowComponent } from './ticket-row.component';
import { TicketListResponse } from './ticket.model';
import { TicketsService } from './tickets.service';

type ListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'empty' | 'ready'; data: TicketListResponse };

const LOADING: ListState = { status: 'loading' };

// Orden, búsqueda, chips y paginador todavía no hacen nada: llegan en T6.1 y T6.4.
@Component({
  selector: 'app-ticket-list',
  imports: [LucideDynamicIcon, RouterLink, TicketRowComponent],
  templateUrl: './ticket-list.component.html',
  styleUrl: './ticket-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketListComponent {
  private readonly tickets = inject(TicketsService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly retries = new Subject<void>();
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('heading');

  private readonly filter$ = inject(ActivatedRoute).queryParamMap.pipe(
    map((params) =>
      parseTicketFilter(params.get('view'), params.get('systemId'), this.auth.role() === 'Cliente'),
    ),
  );
  protected readonly filter = toSignal(this.filter$, { requireSync: true });

  // switchMap descarta la respuesta vieja; catchError va adentro para no cortar el flujo.
  protected readonly state = toSignal(
    combineLatest([this.filter$, this.retries.pipe(startWith(undefined))]).pipe(
      switchMap(([filter]) =>
        this.tickets.list(toListQuery(filter)).pipe(
          map((data): ListState => ({ status: data.items.length ? 'ready' : 'empty', data })),
          catchError((error: unknown) =>
            of<ListState>({ status: 'error', message: toApiError(error).message }),
          ),
          startWith(LOADING),
        ),
      ),
    ),
    { initialValue: LOADING },
  );

  // El nombre del sistema solo hace falta si la URL filtra por uno. undefined: se está buscando;
  // null: no existe o no se pudo saber.
  private readonly pickedSystem = toSignal(
    this.filter$.pipe(
      switchMap(({ systemId }) =>
        systemId === undefined
          ? of(undefined)
          : this.tickets.systems().pipe(
              map((systems) => systems.find((system) => system.id === systemId)?.name ?? null),
              catchError(() => of(null)),
              startWith(undefined),
            ),
      ),
    ),
  );
  private readonly systemName = computed(() => {
    if (this.filter().systemId === undefined) return undefined;
    const state = this.state();
    return (
      this.pickedSystem() ?? (state.status === 'ready' ? state.data.items[0].systemName : null)
    );
  });
  protected readonly systemChip = computed(() => {
    const { systemId } = this.filter();
    if (systemId === undefined) return 'todos';
    return this.systemName() ?? (this.pickedSystem() === undefined ? '…' : `#${systemId}`);
  });

  protected readonly view = computed(() => TICKET_VIEWS[this.filter().view]);
  protected readonly title = computed(() => {
    const view = this.view();
    const label = (this.auth.role() === 'Cliente' && view.clientLabel) || view.label;
    // Sin el nombre del sistema, queda el título de la vista.
    return this.systemName() ?? label;
  });

  protected readonly countLabel = computed(() => {
    const state = this.state();
    if (!('data' in state)) return '';
    const { total } = state.data;
    return total === 1 ? '1 ticket' : `${total} tickets`;
  });
  protected readonly range = computed(() => {
    const state = this.state();
    if (!('data' in state)) return '';
    const { page, pageSize, total } = state.data;
    const first = Math.min((page - 1) * pageSize + 1, total);
    return `${first}–${Math.min(page * pageSize, total)} de ${total}`;
  });

  // Los query params viajan con el detalle: la barra lateral sigue marcando la vista de origen.
  protected openTicket(id: number): void {
    void this.router.navigate(['/tickets', id], { queryParamsHandling: 'preserve' });
  }

  protected retry(): void {
    this.focusHeading();
    this.retries.next();
  }

  // "Reintentar" y "Ver sin asignar" desaparecen al usarlos: el foco no puede quedar en el aire.
  protected focusHeading(): void {
    this.heading().nativeElement.focus();
  }

  protected readonly skeletons = [1, 2, 3, 4];
  protected readonly downIcon = LucideChevronDown;
  protected readonly searchIcon = LucideSearch;
  protected readonly filterIcon = LucideFunnel;
  protected readonly inboxIcon = LucideInbox;
  protected readonly alertIcon = LucideTriangleAlert;
  protected readonly retryIcon = LucideRotateCw;
  protected readonly prevIcon = LucideChevronLeft;
  protected readonly nextIcon = LucideChevronRight;
}
