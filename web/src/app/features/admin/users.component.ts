import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import {
  LucideDynamicIcon,
  LucidePenLine,
  LucidePlus,
  LucideRotateCw,
  LucideSearch,
  LucideTriangleAlert,
} from '@lucide/angular';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  of,
  startWith,
  Subject,
  switchMap,
} from 'rxjs';
import type { Role } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { toApiError } from '../../core/http/api-error';
import { ConfirmDialogComponent } from '../../shared/confirm-dialog.component';
import { dayTime, shortDate } from '../../shared/dates';
import { initials } from '../../shared/initials';
import { PaginatorComponent } from '../../shared/paginator.component';
import { ROLE_LABELS } from '../../shared/role-labels';
import { isId } from '../../shared/ticket-views';
import { UserFormComponent } from './user-form.component';
import { UserItem, UserListResponse, UsersService } from './users.service';

interface UserFilter {
  role?: Role;
  q?: string;
  page?: number;
}

type ListState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'empty' | 'ready'; data: UserListResponse };

const LOADING: ListState = { status: 'loading' };
const PAGE_SIZE = 10;

/** El panel abierto: `user` null es un alta. `key` crea un formulario nuevo en cada apertura. */
interface Panel {
  user: UserItem | null;
  key: number;
}

const ROLE_TABS: { role: Role | undefined; label: string }[] = [
  { role: undefined, label: 'Todos' },
  { role: 'Cliente', label: 'Clientes' },
  { role: 'Tecnico', label: 'Técnicos' },
  { role: 'Admin', label: 'Admin' },
];

const clean = (text: string) => text.trim().slice(0, 100).trim();

/** Lee la URL. Lo inválido se trata como ausente. */
function parseFilter(params: ParamMap): UserFilter {
  const result: UserFilter = {};
  const role = params.get('role');
  if (role && Object.hasOwn(ROLE_LABELS, role)) result.role = role as Role;
  const q = params.get('q')?.trim();
  if (q && q.length <= 100) result.q = q;
  const page = params.get('page');
  // isId limita a 9 dígitos, y la API admite hasta 42 millones.
  if (isId(page) && Number(page) > 1 && Number(page) <= 42_949_672) result.page = Number(page);
  return result;
}

// Hoy y ayer como en el resto de la app; para atrás, día y hora como en el diseño de usuarios.
const loginDate = (iso: string) => {
  const short = shortDate(iso);
  return /^(hoy|ayer) /.test(short) ? short : dayTime(iso);
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

@Component({
  selector: 'app-users',
  imports: [
    ConfirmDialogComponent,
    LucideDynamicIcon,
    PaginatorComponent,
    ReactiveFormsModule,
    UserFormComponent,
  ],
  templateUrl: './users.component.html',
  styleUrl: './users.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UsersComponent {
  private readonly users = inject(UsersService);
  private readonly router = inject(Router);
  private readonly retries = new Subject<void>();
  private readonly session = inject(AuthService).user;
  private readonly form = viewChild(UserFormComponent);
  private readonly discard = viewChild.required<ConfirmDialogComponent>('discard');
  private opened = 0;
  /** El botón que abrió el panel: ahí vuelve el foco al cerrarlo. */
  private opener?: HTMLElement;
  /** Lo que se iba a hacer cuando se pidió confirmar el descarte. */
  private pending?: () => void;
  /** Se guardó algo y la lista que lo refleja todavía no se pintó. */
  private saved = false;
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('heading');

  private readonly filter$ = inject(ActivatedRoute).queryParamMap.pipe(map(parseFilter));
  protected readonly filter = toSignal(this.filter$, { requireSync: true });

  protected readonly search = new FormControl('', { nonNullable: true });
  /** La búsqueda que se acaba de pedir: cuando vuelve en la URL no se toca el campo. */
  private typed?: string;
  /** La URL cambió por otra cosa: se descarta la búsqueda pendiente. */
  private readonly external = new Subject<void>();

  // switchMap descarta la respuesta vieja; catchError va adentro para no cortar el flujo.
  protected readonly state = toSignal(
    this.retries.pipe(
      startWith(undefined),
      switchMap(() => this.filter$),
      switchMap((current) =>
        // Después de un cambio se vuelve a pedir sin pasar por "Cargando".
        this.users.changes.pipe(
          startWith(undefined),
          switchMap(() =>
            this.users.list({ ...current, pageSize: PAGE_SIZE }).pipe(
              map((data) => this.loaded(data)),
              catchError((error: unknown) =>
                of<ListState>({ status: 'error', message: toApiError(error).message }),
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
    return 'data' in state ? state.data : null;
  });
  protected readonly total = computed(() => this.data()?.total ?? null);
  protected readonly page = computed(() => this.data()?.page ?? 1);
  protected readonly rows = computed(() =>
    (this.data()?.items ?? []).map((user) => ({
      ...user,
      initials: initials(user.name),
      roleLabel: ROLE_LABELS[user.role],
      lastLogin: user.lastLoginAt ? loginDate(user.lastLoginAt) : 'Nunca',
    })),
  );
  // Los totales no dependen de los filtros: mientras carga se sigue viendo el último.
  private readonly counts = linkedSignal<
    UserListResponse | null,
    UserListResponse['counts'] | null
  >({
    source: this.data,
    computation: (data, previous) => data?.counts ?? previous?.value ?? null,
  });
  protected readonly subtitle = computed(() => {
    const counts = this.counts();
    if (!counts) return '';
    const { clientes, tecnicos, admins } = counts;
    return (
      `${plural(clientes + tecnicos + admins, 'usuario', 'usuarios')}: ` +
      `${plural(clientes, 'cliente', 'clientes')}, ` +
      `${plural(tecnicos, 'técnico', 'técnicos')} y ${plural(admins, 'admin', 'admins')}.`
    );
  });

  protected readonly panel = signal<Panel | null>(null);
  protected readonly editingSelf = computed(() => {
    const id = this.panel()?.user?.id;
    return id !== undefined && id === this.session()?.id;
  });

  constructor() {
    this.users.changes.pipe(takeUntilDestroyed()).subscribe(() => (this.saved = true));
    // La fila de donde venía el foco puede irse con la recarga (otro rol, otra página).
    afterRenderEffect(() => {
      if (this.state().status === 'loading' || !this.saved) return;
      this.saved = false;
      if (document.activeElement === document.body) this.heading().nativeElement.focus();
    });
    this.filter$.pipe(takeUntilDestroyed()).subscribe(({ q = '' }) => this.syncSearch(q));
    this.external
      .pipe(
        startWith(undefined),
        switchMap(() =>
          this.search.valueChanges.pipe(map(clean), debounceTime(300), distinctUntilChanged()),
        ),
        // Sin cambios respecto de la URL, o yéndose a otra pantalla, no hay nada que pedir.
        filter((q) => q !== (this.filter().q ?? '') && !this.router.currentNavigation()),
        takeUntilDestroyed(),
      )
      .subscribe((q) => {
        this.typed = q;
        this.apply({ q: q || undefined }, true);
      });
  }

  private syncSearch(q: string): void {
    const own = q === this.typed;
    this.typed = undefined;
    if (own) return;
    this.external.next();
    // Si ya dice lo mismo no se reescribe: se perderían los espacios y el cursor.
    if (clean(this.search.value) !== q) this.search.setValue(q, { emitEvent: false });
  }

  /** El único lugar que escribe la URL. Cualquier cambio de filtro vuelve a la página 1. */
  private apply(patch: UserFilter, replaceUrl = false): void {
    const queryParams = { ...this.filter(), page: undefined, ...patch };
    void this.router.navigate(['/admin/usuarios'], { queryParams, replaceUrl });
  }

  // Lo escrito que todavía esperaba los 300 ms viaja con el cambio y no se pierde.
  protected chooseRole(role: Role | undefined): void {
    this.apply({ role, q: clean(this.search.value) || undefined });
  }

  protected goTo(page: number): void {
    this.apply({ page: page > 1 ? page : undefined });
  }

  protected clearFilters(): void {
    this.heading().nativeElement.focus();
    this.apply({ role: undefined, q: undefined });
  }

  // Una página que ya no existe (URL vieja o escrita a mano) se cambia por la última.
  private loaded(data: UserListResponse): ListState {
    const last = Math.max(1, Math.ceil(data.total / data.pageSize));
    if (data.page <= last) return { status: data.items.length ? 'ready' : 'empty', data };
    this.apply({ page: last > 1 ? last : undefined }, true);
    return LOADING;
  }

  protected open(user: UserItem | null, trigger: HTMLElement): void {
    const panel = this.panel();
    if (panel && panel.user?.id === user?.id) {
      this.form()?.focusTitle();
      return;
    }
    this.leave(() => {
      this.opener = trigger;
      this.panel.set({ user, key: ++this.opened });
    });
  }

  protected close(): void {
    this.leave(() => this.hide());
  }

  // Con un guardado en curso no se cambia de panel; con cambios sin guardar, se pregunta.
  private leave(then: () => void): void {
    const form = this.form();
    if (form?.saving()) return;
    if (form?.dirty()) {
      this.pending = then;
      this.discard().open();
    } else {
      then();
    }
  }

  protected confirmDiscard(): void {
    this.pending?.();
  }

  protected hide(): void {
    this.panel.set(null);
    this.opener?.focus();
    // El botón puede haberse ido o estar oculto (cambió el ancho): el foco no queda en el aire.
    if (!this.opener || document.activeElement !== this.opener)
      this.heading().nativeElement.focus();
  }

  protected retry(): void {
    // El botón desaparece: el foco no puede quedar en el aire.
    this.heading().nativeElement.focus();
    this.retries.next();
  }

  protected readonly tabs = ROLE_TABS;
  protected readonly pageSize = PAGE_SIZE;
  protected readonly skeletons = [1, 2, 3, 4];
  protected readonly editIcon = LucidePenLine;
  protected readonly plusIcon = LucidePlus;
  protected readonly searchIcon = LucideSearch;
  protected readonly alertIcon = LucideTriangleAlert;
  protected readonly retryIcon = LucideRotateCw;
}
