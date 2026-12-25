import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  ActivatedRoute,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  Router,
  RouterLink,
} from '@angular/router';
import {
  LucideDynamicIcon,
  LucideInbox,
  LucideRotateCw,
  LucideSearchX,
  LucideTriangleAlert,
} from '@lucide/angular';
import {
  asapScheduler,
  catchError,
  combineLatest,
  distinctUntilChanged,
  EMPTY,
  filter,
  map,
  Observable,
  observeOn,
  of,
  startWith,
  Subject,
  switchMap,
  take,
  tap,
} from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { toApiError } from '../../core/http/api-error';
import { PaginatorComponent } from '../../shared/paginator.component';
import { ShortcutsService } from '../../shared/shortcuts.service';
import {
  listTitle,
  parseTicketFilter,
  TicketFilter,
  TicketListQuery,
  toListQuery,
  toUrlParams,
} from '../../shared/ticket-views';
import { WIDE_SCREEN } from '../../shared/wide-screen';
import { TicketFiltersComponent } from './ticket-filters.component';
import { TicketRowComponent } from './ticket-row.component';
import { TicketListItem, TicketListResponse } from './ticket.model';
import { TicketsService } from './tickets.service';

type ListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'empty' | 'ready'; data: TicketListResponse };

const LOADING: ListState = { status: 'loading' };

// La columna de la lista. La vista previa la pone InboxComponent.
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
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly wide = inject(WIDE_SCREEN);
  protected readonly shortcuts = inject(ShortcutsService);
  private readonly retries = new Subject<void>();
  /** La fila que tenía el foco cuando llegó una respuesta del listado. */
  private focusedRow: HTMLElement | null = null;
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('heading');

  private readonly filter$ = inject(ActivatedRoute).queryParamMap.pipe(
    map((params) => parseTicketFilter(params, this.auth.role() === 'Cliente')),
  );
  readonly filter = toSignal(this.filter$, { requireSync: true });
  /** En pantallas anchas, el ticket que se quiere ver al costado. */
  readonly picked = output<number>();
  /** Flechas sobre la lista: lo mismo que J y K. */
  readonly stepped = output<1 | -1>();
  /** El ticket elegido tiene transiciones de estado para este rol: vale el atajo E. */
  readonly canChangeStatus = input(false);

  // Elegir un ticket cambia la URL pero no el pedido: la lista no se vuelve a pedir.
  private readonly query$ = this.filter$.pipe(
    map(toListQuery),
    distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
  );

  // switchMap descarta la respuesta vieja. Tras un cambio en un ticket se recarga sin esqueleto.
  readonly state = toSignal(
    combineLatest([this.query$, this.retries.pipe(startWith(undefined))]).pipe(
      switchMap(([query]) =>
        this.tickets.changes.pipe(
          startWith(undefined),
          switchMap((_, index) => this.load(query, index > 0)),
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

  protected readonly title = computed(() =>
    listTitle(this.filter(), this.auth.role() === 'Cliente', this.systemName()),
  );

  protected readonly countLabel = computed(() => {
    const total = this.data()?.total;
    if (total === undefined) return '';
    return total === 1 ? '1 ticket' : `${total} tickets`;
  });

  // La fila elegida, una vez que está en el DOM: con F5 puede quedar fuera de la vista.
  private readonly shownSel = computed(() => {
    const { sel } = this.filter();
    return this.data()?.items.some((item) => item.id === sel) ? sel : undefined;
  });

  // Dónde está (o estaba) el elegido: si sale de la vista, J y K siguen desde ese lugar.
  private readonly position = linkedSignal<{ sel?: number; items?: TicketListItem[] }, number>({
    source: () => ({ sel: this.filter().sel, items: this.data()?.items }),
    computation: ({ sel, items }, previous) => {
      const at = items?.findIndex((item) => item.id === sel) ?? -1;
      if (at >= 0) return at;
      return previous && previous.source.sel === sel ? previous.value : -1;
    },
  });
  /** La única fila a la que se llega con Tab. */
  protected readonly tabStop = computed(() => {
    const items = this.data()?.items ?? [];
    const at = Math.min(Math.max(this.position(), 0), items.length - 1);
    return items[at]?.id;
  });

  protected readonly staff = this.auth.role() !== 'Cliente';
  protected readonly wideScreen = this.wide;

  constructor() {
    afterRenderEffect(() => {
      if (this.shownSel() === undefined) return;
      const row = this.host.nativeElement.querySelector('[aria-selected="true"]');
      row?.scrollIntoView?.({ block: 'nearest' });
    });
    // La recarga puede sacar o mover la fila enfocada: el foco no queda en el aire.
    afterRenderEffect(() => {
      this.state();
      const row = this.focusedRow;
      if (!row) return;
      this.focusedRow = null;
      if (document.activeElement !== document.body) return;
      if (row.isConnected) return row.focus({ preventScroll: true });
      const next = this.tabStop();
      if (next === undefined) this.focusHeading();
      else this.focusRow(next);
    });
  }

  /** El ticket al que llevan J (1) o K (-1) desde el elegido. */
  target(delta: 1 | -1): number | undefined {
    const items = this.data()?.items ?? [];
    const at = this.position();
    if (at < 0) return delta > 0 ? items[0]?.id : undefined;
    // Si el elegido salió de la vista, su lugar ya lo ocupa el que seguía.
    const present = items[at]?.id === this.filter().sel;
    const next = delta > 0 ? at + (present ? 1 : 0) : at - 1;
    return items[Math.min(Math.max(next, 0), items.length - 1)]?.id;
  }

  focusRow(id: number): void {
    const at = this.data()?.items.findIndex((item) => item.id === id) ?? -1;
    const row = this.host.nativeElement.querySelectorAll<HTMLElement>('app-ticket-row')[at];
    row?.focus({ preventScroll: true });
    row?.scrollIntoView?.({ block: 'nearest' });
  }

  select(id: number, replaceUrl = false): void {
    this.apply({ sel: id, page: this.filter().page }, replaceUrl);
  }

  /** El único lugar que escribe la URL. Un cambio de filtro vuelve a la página 1 y sin elegido. */
  protected apply(patch: Partial<TicketFilter>, replaceUrl = false): void {
    const filter = { ...this.filter(), page: undefined, sel: undefined, ...patch };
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
  private loaded(data: TicketListResponse): Observable<ListState> {
    const last = Math.max(1, Math.ceil(data.total / data.pageSize));
    if (data.page <= last) {
      return of<ListState>({ status: data.items.length ? 'ready' : 'empty', data });
    }
    // Si el usuario ya está yendo a otro lado, corregir la URL cancelaría su clic: se espera. Si
    // al llegar la consulta es otra, esta respuesta se descarta sola.
    if (this.router.currentNavigation()) {
      return this.router.events.pipe(
        filter(
          (event) =>
            event instanceof NavigationEnd ||
            event instanceof NavigationCancel ||
            event instanceof NavigationError ||
            event instanceof NavigationSkipped,
        ),
        take(1),
        // Al avisar que terminó, el router todavía la da por vigente.
        observeOn(asapScheduler),
        switchMap(() => this.loaded(data)),
        startWith(LOADING),
      );
    }
    this.apply({ page: last > 1 ? last : undefined, sel: this.filter().sel }, true);
    return of(LOADING);
  }

  private load(query: TicketListQuery, background: boolean) {
    const load = this.tickets.list(query).pipe(
      // Antes de pintar: después, una fila que se va ya no tiene el foco.
      tap(() => {
        const active = document.activeElement as HTMLElement;
        const isRow = active.tagName === 'APP-TICKET-ROW';
        this.focusedRow = isRow && this.host.nativeElement.contains(active) ? active : null;
      }),
      switchMap((data) => this.loaded(data)),
      catchError((error: unknown) => {
        // Una recarga en segundo plano que falla deja la lista anterior.
        if (background && this.state().status !== 'loading') return EMPTY;
        return of<ListState>({ status: 'error', message: toApiError(error).message });
      }),
    );
    return background ? load : load.pipe(startWith(LOADING));
  }

  protected pick(id: number): void {
    if (this.wide()) this.picked.emit(id);
    else this.openTicket(id);
  }

  // Los filtros viajan con el detalle: la barra lateral sigue marcando la vista de origen.
  protected openTicket(id: number): void {
    const queryParams = toUrlParams({ ...this.filter(), sel: undefined });
    void this.router.navigate(['/tickets', id], { queryParams });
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
