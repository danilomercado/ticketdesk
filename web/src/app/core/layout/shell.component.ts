import { NgTemplateOutlet } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  IsActiveMatchOptions,
  NavigationEnd,
  Params,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import {
  LucideCheck,
  LucideClock,
  LucideDynamicIcon,
  LucideHourglass,
  LucideIconInput,
  LucideInbox,
  LucideLayoutGrid,
  LucideList,
  LucideLogOut,
  LucidePlus,
  LucideTriangleAlert,
  LucideUserRound,
  LucideUsers,
} from '@lucide/angular';
import { filter } from 'rxjs';
import type { Role } from '../auth/auth.model';
import { AuthService } from '../auth/auth.service';
import { initials } from '../../shared/initials';
import { AccountMenuComponent } from './account-menu.component';

const ROLE_LABELS: Record<Role, string> = {
  Cliente: 'Cliente',
  Tecnico: 'Técnico',
  Admin: 'Admin',
};

interface NavLink {
  label: string;
  path: string;
  params?: Params;
  icon?: LucideIconInput;
  code?: string;
  count?: number;
  hot?: boolean;
  /** Queda activo con cualquier query param (pestaña de la bandeja). */
  anyParams?: boolean;
}

interface NavGroup {
  title: string;
  links: NavLink[];
}

// Cantidades y sistemas de prueba: los reales llegan con la API (T4.4).
const view = (label: string, icon: LucideIconInput, count: number, name?: string): NavLink => ({
  label,
  icon,
  count,
  path: '/tickets',
  params: name ? { view: name } : undefined,
});

const system = (systemId: number, code: string, label: string, count: number): NavLink => ({
  label,
  code,
  count,
  path: '/tickets',
  params: { systemId },
});

const CLIENT_GROUPS: NavGroup[] = [
  {
    title: 'Mis tickets',
    links: [
      view('Abiertos', LucideList, 3),
      view('Esperan mi respuesta', LucideHourglass, 1, 'waiting'),
      view('Resueltos', LucideCheck, 4, 'resolved'),
    ],
  },
];

const STAFF_GROUPS: NavGroup[] = [
  {
    title: 'Bandeja',
    links: [
      view('Activos del equipo', LucideList, 11),
      view('Asignados a mí', LucideUserRound, 5, 'mine'),
      view('Sin asignar', LucideInbox, 3, 'unassigned'),
      { ...view('Vencidos', LucideClock, 3, 'overdue'), hot: true },
      view('Esperando al cliente', LucideHourglass, 2, 'waiting'),
      view('Resueltos', LucideCheck, 2, 'resolved'),
    ],
  },
  {
    title: 'Sistemas',
    links: [
      system(1, 'FA', 'Facturación', 3),
      system(2, 'RH', 'Legajos', 2),
      system(3, 'ST', 'Stock y depósitos', 3),
      system(4, 'PO', 'Portal de clientes', 1),
      system(5, 'TE', 'Tesorería', 0),
    ],
  },
];

const ADMIN_GROUP: NavGroup = {
  title: 'Admin',
  links: [
    { label: 'Tablero', path: '/admin/tablero', icon: LucideLayoutGrid },
    { label: 'Usuarios', path: '/admin/usuarios', icon: LucideUsers },
  ],
};

const NEW_TAB: NavLink = { label: 'Nuevo', path: '/tickets/nuevo', icon: LucidePlus };
const CLIENT_TABS: NavLink[] = [
  { label: 'Mis tickets', path: '/tickets', icon: LucideList, anyParams: true },
  NEW_TAB,
];
const STAFF_TABS: NavLink[] = [
  { label: 'Bandeja', path: '/tickets', icon: LucideInbox, anyParams: true },
  NEW_TAB,
];
const ADMIN_TABS: NavLink[] = [...STAFF_TABS, ...ADMIN_GROUP.links];

const EXACT: IsActiveMatchOptions = {
  paths: 'exact',
  queryParams: 'exact',
  matrixParams: 'ignored',
  fragment: 'ignored',
};

@Component({
  selector: 'app-shell',
  imports: [
    AccountMenuComponent,
    LucideDynamicIcon,
    NgTemplateOutlet,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
  ],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShellComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly leaving = signal(false);
  /** Fallos de "Salir" sin atender: con alguno se muestra el aviso, y cada uno se anuncia. */
  protected readonly failures = signal(0);
  private readonly retry = viewChild<ElementRef<HTMLButtonElement>>('retry');

  constructor() {
    // El aviso es de la pantalla donde se intentó salir.
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.failures.set(0));
    // Con cada fallo, el foco va a "Reintentar" una vez que está en el DOM.
    afterRenderEffect(() => {
      if (this.failures()) this.retry()?.nativeElement.focus();
    });
  }

  protected readonly account = computed(() => {
    const user = this.auth.user();
    if (!user) return null;
    return { name: user.name, initials: initials(user.name), roleLabel: ROLE_LABELS[user.role] };
  });

  protected readonly groups = computed(() => {
    const role = this.auth.role();
    if (!role) return [];
    if (role === 'Cliente') return CLIENT_GROUPS;
    return role === 'Admin' ? [...STAFF_GROUPS, ADMIN_GROUP] : STAFF_GROUPS;
  });

  protected readonly tabs = computed(() => {
    const role = this.auth.role();
    if (!role) return [];
    if (role === 'Cliente') return CLIENT_TABS;
    return role === 'Admin' ? ADMIN_TABS : STAFF_TABS;
  });

  protected readonly exact = EXACT;
  protected readonly anyParams: IsActiveMatchOptions = { ...EXACT, queryParams: 'ignored' };
  protected readonly plusIcon = LucidePlus;
  protected readonly logoutIcon = LucideLogOut;
  protected readonly alertIcon = LucideTriangleAlert;

  protected signOut(): void {
    if (this.leaving()) return;
    this.leaving.set(true);
    this.auth.logout().subscribe({
      next: () => void this.router.navigateByUrl('/login'),
      error: () => {
        this.leaving.set(false);
        this.failures.update((count) => count + 1);
      },
    });
  }

  // Con <base href="/">, seguir "#main" cambiaría de ruta: se mueve solo el foco.
  protected skipToMain(event: Event, main: HTMLElement): void {
    event.preventDefault();
    main.focus();
  }
}
