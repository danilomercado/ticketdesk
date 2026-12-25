import {
  afterNextRender,
  afterRenderEffect,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  numberAttribute,
  signal,
  viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, RouterLink } from '@angular/router';
import {
  LucideDynamicIcon,
  LucideExternalLink,
  LucideRotateCw,
  LucideSearchX,
  LucideTriangleAlert,
} from '@lucide/angular';
import {
  catchError,
  combineLatest,
  EMPTY,
  forkJoin,
  map,
  of,
  startWith,
  Subject,
  switchMap,
} from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { toApiError } from '../../core/http/api-error';
import { dayTime } from '../../shared/dates';
import { initials } from '../../shared/initials';
import { PriorityTagComponent } from '../../shared/ticket-badges.component';
import { nextStatuses, TICKET_STATUS } from '../../shared/ticket-meta';
import { inboxTexts, listTitle, parseTicketFilter } from '../../shared/ticket-views';
import { WaitTimeComponent } from '../../shared/wait-time.component';
import { TicketActionsComponent } from './ticket-actions.component';
import { TicketAsideComponent } from './ticket-aside.component';
import { TicketReplyComponent } from './ticket-reply.component';
import { TicketThreadComponent } from './ticket-thread.component';
import { CommentItem, TicketDetail } from './ticket.model';
import { TicketsService } from './tickets.service';

type DetailState =
  | { status: 'loading' | 'missing' }
  | { status: 'error'; message: string }
  | { status: 'ready'; ticket: TicketDetail; comments: CommentItem[] };

const LOADING: DetailState = { status: 'loading' };

@Component({
  selector: 'app-ticket-detail',
  imports: [
    LucideDynamicIcon,
    PriorityTagComponent,
    RouterLink,
    TicketActionsComponent,
    TicketAsideComponent,
    TicketReplyComponent,
    TicketThreadComponent,
    WaitTimeComponent,
  ],
  templateUrl: './ticket-detail.component.html',
  styleUrl: './ticket-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.preview]': 'preview()' },
})
export class TicketDetailComponent {
  private readonly tickets = inject(TicketsService);
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);
  private readonly retries = new Subject<void>();
  private readonly refreshes = new Subject<void>();
  /** Falló la recarga en segundo plano: se sigue viendo lo anterior. */
  protected readonly stale = signal<string | null>(null);
  private readonly heading = viewChild<ElementRef<HTMLHeadingElement>>('heading');
  /** Id del ticket cuya próxima carga puede llevarse el control que tenía el foco. */
  private checkFocus: number | null = null;
  // Para los atajos de la bandeja: solo existen con el ticket cargado.
  private readonly actions = viewChild(TicketActionsComponent);
  private readonly reply = viewChild(TicketReplyComponent);

  /** De la ruta llega como texto. */
  readonly id = input.required({ transform: numberAttribute });
  /** Vista previa de la bandeja (T6.4): sin migas y con un título de menor nivel. */
  readonly preview = input(false, { transform: booleanAttribute });

  // Al cambiar el id, el efecto de toObservable corre antes que la plantilla: el ticket anterior
  // pasa a "cargando" sin llegar a pintarse.
  protected readonly state = toSignal(
    combineLatest([toObservable(this.id), this.retries.pipe(startWith(undefined))]).pipe(
      switchMap(([id]) => {
        this.stale.set(null);
        return this.refreshes.pipe(
          startWith(undefined),
          switchMap((_, index) => this.load(id, index > 0)),
        );
      }),
    ),
    { initialValue: LOADING },
  );
  // Lo que confirma una acción se ve enseguida; la recarga siguiente lo vuelve a fijar.
  protected readonly ticket = linkedSignal(() => {
    const state = this.state();
    return state.status === 'ready' ? state.ticket : null;
  });
  protected readonly active = computed(() => {
    const ticket = this.ticket();
    return !!ticket && TICKET_STATUS[ticket.status].active;
  });

  readonly canChangeStatus = computed(() => {
    const ticket = this.ticket();
    return !!ticket && nextStatuses(ticket.status, this.auth.role()).length > 0;
  });

  // La API es la que manda: un Cliente solo edita mientras está Abierto.
  protected readonly canEdit = computed(
    () => this.auth.role() !== 'Cliente' || this.ticket()?.status === 'Abierto',
  );

  private readonly query = toSignal(inject(ActivatedRoute).queryParams, { initialValue: {} });
  /** El listado del que se vino, con todos sus filtros. */
  protected readonly origin = computed(() => {
    const params: Record<string, string> = this.query();
    const isClient = this.auth.role() === 'Cliente';
    const filter = parseTicketFilter(convertToParamMap(params), isClient);
    const ticket = this.ticket();
    // Del sistema solo se sabe el nombre si es el del ticket.
    const system = ticket && filter.systemId === ticket.systemId ? ticket.systemName : null;
    return { label: listTitle(filter, isClient, system), params };
  });

  /** "Abrir": el detalle completo, con los filtros y sin el elegido de la bandeja. */
  protected readonly openParams = computed(() => ({ ...this.query(), sel: null }));

  constructor() {
    const title = inject(Title);
    // Con la carga ya pintada (tras una acción o "Reintentar"): si el control enfocado
    // desapareció, el foco pasa al encabezado, también al del "no encontrado".
    afterRenderEffect(() => {
      const { status } = this.state();
      this.heading();
      if (status === 'loading' || this.checkFocus === null) return;
      if (this.checkFocus === this.id()) this.rescueFocus();
      this.checkFocus = null;
    });
    effect(() => {
      const ticket = this.ticket();
      if (ticket && !this.preview()) title.setTitle(`#${ticket.id} · TicketDesk`);
    });
  }

  assignToMe(): void {
    this.actions()?.assignToMe();
  }

  openStatus(): void {
    this.actions()?.openStatus();
  }

  hasDraft(): boolean {
    return this.reply()?.hasDraft() ?? false;
  }

  focusReply(): void {
    this.reply()?.focus();
  }

  /** Tras una acción: vuelve a pedir todo sin esqueleto ni desmontar la pantalla. */
  protected refresh(): void {
    this.refreshes.next();
  }

  /** Un cambio de estado o de asignado: con `updated` se muestra ya; siempre se recarga. */
  protected applied(updated?: TicketDetail): void {
    if (updated) this.ticket.set(updated);
    this.checkFocus = this.id();
    this.refresh();
    // Lo que ya confirmó la API puede sacar el control antes de que llegue la recarga.
    afterNextRender(() => this.rescueFocus(), { injector: this.injector });
  }

  /** Solo si el foco quedó en el aire: no se lo quita a otro control. */
  private rescueFocus(): void {
    if (document.activeElement === document.body) this.heading()?.nativeElement.focus();
  }

  protected retryRefresh(): void {
    // El aviso desaparece: el foco no puede quedar en el aire.
    this.heading()?.nativeElement.focus();
    this.refresh();
  }

  private load(id: number, background: boolean) {
    const load = forkJoin({
      ticket: this.tickets.get(id),
      comments: this.tickets.comments(id),
    }).pipe(
      map((data): DetailState => {
        this.stale.set(null);
        return { status: 'ready', ...data };
      }),
      catchError((error: unknown) => {
        const { status, message } = toApiError(error);
        if (status === 404) return of<DetailState>({ status: 'missing' });
        if (!background) return of<DetailState>({ status: 'error', message });
        this.stale.set(message);
        return EMPTY;
      }),
    );
    return background ? load : load.pipe(startWith(LOADING));
  }

  protected retry(): void {
    // "Reintentar" desaparece: el foco pasa al encabezado, que sigue al cargar, fallar o mostrar.
    this.heading()?.nativeElement.focus();
    this.checkFocus = this.id();
    this.retries.next();
  }

  protected readonly back = inboxTexts(this.auth.role()).back;
  protected readonly dayTime = dayTime;
  protected readonly initials = initials;
  protected readonly skeletons = [1, 2, 3];
  protected readonly alertIcon = LucideTriangleAlert;
  protected readonly retryIcon = LucideRotateCw;
  protected readonly missingIcon = LucideSearchX;
  protected readonly openIcon = LucideExternalLink;
}
