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
  LucideDynamicIcon,
  LucideInbox,
  LucideRotateCw,
  LucideSearchX,
  LucideTriangleAlert,
} from '@lucide/angular';
import { catchError, combineLatest, map, of, startWith, Subject, switchMap } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { toApiError } from '../../core/http/api-error';
import { PaginatorComponent } from '../../shared/paginator.component';
import {
  parseTicketFilter,
  TICKET_VIEWS,
  TicketFilter,
  toListQuery,
  toUrlParams,
} from '../../shared/ticket-views';
import { TicketFiltersComponent } from './ticket-filters.component';
import { TicketRowComponent } from './ticket-row.component';
import { TicketListResponse } from './ticket.model';
import { TicketsService } from './tickets.service';

type ListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'empty' | 'ready'; data: TicketListResponse };

const LOADING: ListState = { status: 'loading' };

// Los atajos de teclado y la vista previa llegan en T6.4.
@Component({
  selector: 'app-ticket-list',
  imports: [
    LucideDynamicIcon,
    PaginatorComponent,
    RouterLink,
    TicketFiltersComponent,
    TicketRowComponent,
  ],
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
    map((params) => parseTicketFilter(params, this.auth.role() === 'Cliente')),
  );
  protected readonly filter = toSignal(this.filter$, { requireSync: true });

  // switchMap descarta la respuesta vieja; catchError va adentro para no cortar el flujo.
  protected readonly state = toSignal(
    combineLatest([this.filter$, this.retries.pipe(startWith(undefined))]).pipe(
      switchMap(([filter]) =>
        this.tickets.list(toListQuery(filter)).pipe(
          map((data) => this.loaded(data)),
          catchError((error: unknown) =>
            of<ListState>({ status: 'error', message: toApiError(error).message }),
          ),
          startWith(LOADING),
        ),
      ),
    ),
    { initialValue: LOADING },
  );

  // undefined: se están buscando; null: no se pudieron saber.
  protected readonly systems = toSignal(this.tickets.systems().pipe(catchError(() => of(null))));
  protected readonly systemName = computed(() => {
    const { systemId } = this.filter();
    if (systemId === undefined) return null;
    const picked = this.systems()?.find((system) => system.id === systemId);
    const state = this.state();
    return picked?.name ?? (state.status === 'ready' ? state.data.items[0].systemName : null);
  });
  protected readonly data = computed(() => {
    const state = this.state();
    return 'data' in state ? state.data : null;
  });
  protected readonly filtered = computed(() => {
    const { status, priority, systemId, q } = this.filter();
    return [status, priority, systemId, q].some((value) => value !== undefined);
  });

  protected readonly view = computed(() => TICKET_VIEWS[this.filter().view]);
  protected readonly title = computed(() => {
    const view = this.view();
    const isClient = this.auth.role() === 'Cliente';
    const label = (isClient && view.clientLabel) || view.label;
    const { view: key, status } = this.filter();
    if (key !== 'active') return label;
    // Sin vista manda el sistema; con otro estado elegido, la lista ya no es la de los activos.
    const other = isClient ? 'Mis tickets' : 'Tickets';
    return this.systemName() ?? (status === undefined ? label : other);
  });

  protected readonly countLabel = computed(() => {
    const total = this.data()?.total;
    if (total === undefined) return '';
    return total === 1 ? '1 ticket' : `${total} tickets`;
  });

  /** El único lugar que escribe la URL. Cualquier cambio de filtro vuelve a la página 1. */
  protected apply(patch: Partial<TicketFilter>, replaceUrl = false): void {
    const filter = { ...this.filter(), page: undefined, ...patch };
    void this.router.navigate(['/tickets'], { queryParams: toUrlParams(filter), replaceUrl });
  }

  protected goTo(page: number): void {
    this.apply({ page: page > 1 ? page : undefined });
  }

  protected clearFilters(): void {
    this.focusHeading();
    this.apply({ status: undefined, priority: undefined, systemId: undefined, q: undefined });
  }

  // Una página que ya no existe (URL vieja o escrita a mano) se cambia por la última.
  private loaded(data: TicketListResponse): ListState {
    const last = Math.max(1, Math.ceil(data.total / data.pageSize));
    if (data.page <= last) return { status: data.items.length ? 'ready' : 'empty', data };
    // Si el usuario ya está yendo a otro lado, corregir la URL cancelaría su clic.
    if (this.router.currentNavigation()) return LOADING;
    this.apply({ page: last > 1 ? last : undefined }, true);
    return LOADING;
  }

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
  protected readonly inboxIcon = LucideInbox;
  protected readonly noMatchIcon = LucideSearchX;
  protected readonly alertIcon = LucideTriangleAlert;
  protected readonly retryIcon = LucideRotateCw;
}
