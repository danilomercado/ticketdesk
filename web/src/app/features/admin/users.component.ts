import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  linkedSignal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { LucideDynamicIcon, LucideRotateCw, LucideTriangleAlert } from '@lucide/angular';
import { catchError, map, of, startWith, Subject, switchMap } from 'rxjs';
import type { Role } from '../../core/auth/auth.model';
import { toApiError } from '../../core/http/api-error';
import { shortDate } from '../../shared/dates';
import { initials } from '../../shared/initials';
import { PaginatorComponent } from '../../shared/paginator.component';
import { ROLE_LABELS } from '../../shared/role-labels';
import { isId } from '../../shared/ticket-views';
import { UserListResponse, UsersService } from './users.service';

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

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

@Component({
  selector: 'app-users',
  imports: [LucideDynamicIcon, PaginatorComponent],
  templateUrl: './users.component.html',
  styleUrl: './users.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UsersComponent {
  private readonly users = inject(UsersService);
  private readonly router = inject(Router);
  private readonly retries = new Subject<void>();
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('heading');

  private readonly filter$ = inject(ActivatedRoute).queryParamMap.pipe(map(parseFilter));
  protected readonly filter = toSignal(this.filter$, { requireSync: true });

  // switchMap descarta la respuesta vieja; catchError va adentro para no cortar el flujo.
  protected readonly state = toSignal(
    this.retries.pipe(
      startWith(undefined),
      switchMap(() => this.filter$),
      switchMap((current) =>
        this.users.list({ ...current, pageSize: PAGE_SIZE }).pipe(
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
      lastLogin: user.lastLoginAt ? shortDate(user.lastLoginAt) : 'Nunca',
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

  /** El único lugar que escribe la URL. */
  private apply(patch: UserFilter, replaceUrl = false): void {
    const queryParams = { ...this.filter(), page: undefined, ...patch };
    void this.router.navigate(['/admin/usuarios'], { queryParams, replaceUrl });
  }

  protected goTo(page: number): void {
    this.apply({ page: page > 1 ? page : undefined });
  }

  // Una página que ya no existe (URL vieja o escrita a mano) se cambia por la última.
  private loaded(data: UserListResponse): ListState {
    const last = Math.max(1, Math.ceil(data.total / data.pageSize));
    if (data.page <= last) return { status: data.items.length ? 'ready' : 'empty', data };
    this.apply({ page: last > 1 ? last : undefined }, true);
    return LOADING;
  }

  protected retry(): void {
    // El botón desaparece: el foco no puede quedar en el aire.
    this.heading().nativeElement.focus();
    this.retries.next();
  }

  protected readonly pageSize = PAGE_SIZE;
  protected readonly skeletons = [1, 2, 3, 4];
  protected readonly alertIcon = LucideTriangleAlert;
  protected readonly retryIcon = LucideRotateCw;
}
