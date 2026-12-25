import {
  afterRenderEffect,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  numberAttribute,
  viewChild,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, RouterLink } from '@angular/router';
import {
  LucideDynamicIcon,
  LucideRotateCw,
  LucideSearchX,
  LucideTriangleAlert,
} from '@lucide/angular';
import { catchError, combineLatest, forkJoin, map, of, startWith, Subject, switchMap } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { toApiError } from '../../core/http/api-error';
import { dayTime } from '../../shared/dates';
import { initials } from '../../shared/initials';
import { PriorityTagComponent, StatusBadgeComponent } from '../../shared/ticket-badges.component';
import { TICKET_STATUS } from '../../shared/ticket-meta';
import { inboxTexts, parseTicketFilter, TICKET_VIEWS } from '../../shared/ticket-views';
import { WaitTimeComponent } from '../../shared/wait-time.component';
import { TicketAsideComponent } from './ticket-aside.component';
import { TicketThreadComponent } from './ticket-thread.component';
import { CommentItem, TicketDetail } from './ticket.model';
import { TicketsService } from './tickets.service';

type DetailState =
  | { status: 'loading' | 'missing' }
  | { status: 'error'; message: string }
  | { status: 'ready'; ticket: TicketDetail; comments: CommentItem[] };

const LOADING: DetailState = { status: 'loading' };

// Las acciones de estado y asignado y la caja de respuesta llegan en T6.3.
@Component({
  selector: 'app-ticket-detail',
  imports: [
    LucideDynamicIcon,
    PriorityTagComponent,
    RouterLink,
    StatusBadgeComponent,
    TicketAsideComponent,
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
  private readonly retries = new Subject<void>();
  private readonly heading = viewChild<ElementRef<HTMLHeadingElement>>('heading');
  private retried = false;

  /** De la ruta llega como texto. */
  readonly id = input.required({ transform: numberAttribute });
  /** Vista previa de la bandeja (T6.4): sin migas y con un título de menor nivel. */
  readonly preview = input(false, { transform: booleanAttribute });

  // Al cambiar el id, el efecto de toObservable corre antes que la plantilla: el ticket anterior
  // pasa a "cargando" sin llegar a pintarse.
  protected readonly state = toSignal(
    combineLatest([toObservable(this.id), this.retries.pipe(startWith(undefined))]).pipe(
      switchMap(([id]) =>
        forkJoin({ ticket: this.tickets.get(id), comments: this.tickets.comments(id) }).pipe(
          map((data): DetailState => ({ status: 'ready', ...data })),
          catchError((error: unknown) => {
            const { status, message } = toApiError(error);
            return of<DetailState>(
              status === 404 ? { status: 'missing' } : { status: 'error', message },
            );
          }),
          startWith(LOADING),
        ),
      ),
    ),
    { initialValue: LOADING },
  );
  protected readonly ticket = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? state.ticket : null;
  });
  protected readonly active = computed(() => {
    const ticket = this.ticket();
    return !!ticket && TICKET_STATUS[ticket.status].active;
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
    const view = TICKET_VIEWS[filter.view];
    const label = (isClient && view.clientLabel) || view.label;
    const ticket = this.ticket();
    // Sin vista, el listado se llama como el sistema; solo se puede nombrar si es el del ticket.
    const bySystem = filter.view === 'active' && ticket && filter.systemId === ticket.systemId;
    return { label: bySystem ? ticket.systemName : label, params };
  });

  constructor() {
    const title = inject(Title);
    // Si reintentar termina en "no encontrado", el encabezado enfocado desaparece: va al nuevo.
    afterRenderEffect(() => {
      const { status } = this.state();
      const heading = this.heading();
      if (status === 'loading' || !this.retried) return;
      this.retried = false;
      if (status === 'missing' && document.activeElement === document.body) {
        heading?.nativeElement.focus();
      }
    });
    effect(() => {
      const ticket = this.ticket();
      if (ticket && !this.preview()) title.setTitle(`#${ticket.id} · TicketDesk`);
    });
  }

  protected retry(): void {
    // "Reintentar" desaparece: el foco pasa al encabezado, que sigue al cargar, fallar o mostrar.
    this.heading()?.nativeElement.focus();
    this.retried = true;
    this.retries.next();
  }

  protected readonly back = inboxTexts(this.auth.role()).back;
  protected readonly dayTime = dayTime;
  protected readonly initials = initials;
  protected readonly skeletons = [1, 2, 3];
  protected readonly alertIcon = LucideTriangleAlert;
  protected readonly retryIcon = LucideRotateCw;
  protected readonly missingIcon = LucideSearchX;
}
