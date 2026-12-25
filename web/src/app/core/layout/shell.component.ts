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
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Params, Router, RouterLink, RouterOutlet } from '@angular/router';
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
import {
  catchError,
  combineLatest,
  distinctUntilChanged,
  filter,
  forkJoin,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { TicketsService } from '../../features/tickets/tickets.service';
import { initials } from '../../shared/initials';
import { ROLE_LABELS } from '../../shared/role-labels';
import { inboxTexts, TICKET_VIEWS, TicketViewKey } from '../../shared/ticket-views';
import { AccountMenuComponent } from './account-menu.component';
import { INBOX_KEY, navKey } from './nav-key';

interface NavLink {
  label: string;
  path: string;
  params?: Params;
  icon?: LucideIconInput;
  code?: string;
  count?: number;
  hot?: boolean;
  /** Queda activo con cualquier vista (pestaña de la bandeja). */
  anyView?: boolean;
}

interface NavGroup {
  title: string;
  links: NavLink[];
}

const CLIENT_VIEWS: [TicketViewKey, LucideIconInput][] = [
  ['active', LucideList],
  ['waiting', LucideHourglass],
  ['resolved', LucideCheck],
];
const STAFF_VIEWS: [TicketViewKey, LucideIconInput][] = [
  ['active', LucideList],
  ['mine', LucideUserRound],
  ['unassigned', LucideInbox],
  ['overdue', LucideClock],
  ['waiting', LucideHourglass],
  ['resolved', LucideCheck],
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
  { label: inboxTexts('Cliente').name, path: '/tickets', icon: LucideList, anyView: true },
  NEW_TAB,
];
const STAFF_TABS: NavLink[] = [
  { label: inboxTexts('Tecnico').name, path: '/tickets', icon: LucideInbox, anyView: true },
  NEW_TAB,
];
const ADMIN_TABS: NavLink[] = [...STAFF_TABS, ...ADMIN_GROUP.links];

@Component({
  selector: 'app-shell',
  imports: [AccountMenuComponent, LucideDynamicIcon, NgTemplateOutlet, RouterLink, RouterOutlet],
  templateUrl: './shell.component.html',
  styleUrl: './shell.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShellComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly tickets = inject(TicketsService);
  private readonly userId = computed(() => this.auth.user()?.id);

  private readonly navigations = this.router.events.pipe(
    filter((event) => event instanceof NavigationEnd),
  );
  private readonly url = toSignal(this.navigations.pipe(map(() => this.router.url)), {
    initialValue: this.router.url,
  });
  // Sistemas y cantidades: al haber sesión y al cambiar de ruta, vista o sistema (no al buscar,
  // filtrar ni paginar). Con una navegación en curso alcanza con esperar su final. Cada respuesta
  // queda marcada con la cuenta que la pidió.
  private readonly loaded = toSignal(
    combineLatest([
      toObservable(this.userId),
      (this.router.currentNavigation()
        ? this.navigations
        : this.navigations.pipe(startWith(null))
      ).pipe(
        map(() => this.countsScope()),
        distinctUntilChanged(),
      ),
      // Y tras cada cambio en un ticket.
      this.tickets.changes.pipe(startWith(undefined)),
    ]).pipe(
      switchMap(([userId]) => {
        if (userId === undefined) return of(null);
        const isClient = this.auth.role() === 'Cliente';
        return forkJoin({
          userId: of(userId),
          counts: this.tickets.counts().pipe(catchError(() => of(null))),
          systems: isClient ? of([]) : this.tickets.systems().pipe(catchError(() => of([]))),
        });
      }),
    ),
  );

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
    const loaded = this.loaded();
    // Lo pedido por otra cuenta no se muestra ni mientras llega lo nuevo.
    const mine = loaded && loaded.userId === this.userId() ? loaded : null;
    const counts = mine?.counts;
    const isClient = role === 'Cliente';

    const views = (isClient ? CLIENT_VIEWS : STAFF_VIEWS).map(([key, icon]): NavLink => {
      const view = TICKET_VIEWS[key];
      return {
        label: (isClient && view.clientLabel) || view.label,
        icon,
        path: '/tickets',
        params: key === 'active' ? undefined : { view: key },
        count: counts?.[key],
        hot: key === 'overdue' && !!counts?.overdue,
      };
    });
    if (isClient) return [{ title: inboxTexts(role).name, links: views }];

    const groups: NavGroup[] = [{ title: inboxTexts(role).name, links: views }];
    if (mine?.systems.length) {
      const links = mine.systems.map((system): NavLink => ({
        label: system.name,
        code: system.code.slice(0, 2),
        path: '/tickets',
        params: { systemId: system.id },
        // Sin respuesta de cantidades no hay número; en una que llegó, el ausente tiene cero.
        count: counts
          ? (counts.systems.find((c) => c.systemId === system.id)?.count ?? 0)
          : undefined,
      }));
      groups.push({ title: 'Sistemas', links });
    }
    return role === 'Admin' ? [...groups, ADMIN_GROUP] : groups;
  });

  protected readonly tabs = computed(() => {
    const role = this.auth.role();
    if (!role) return [];
    if (role === 'Cliente') return CLIENT_TABS;
    return role === 'Admin' ? ADMIN_TABS : STAFF_TABS;
  });

  protected readonly plusIcon = LucidePlus;
  protected readonly logoutIcon = LucideLogOut;
  protected readonly alertIcon = LucideTriangleAlert;

  private countsScope(): string {
    const { queryParamMap } = this.router.parseUrl(this.router.url);
    const path = this.router.url.split('?')[0];
    return `${path}|${queryParamMap.get('view')}|${queryParamMap.get('systemId')}`;
  }

  protected isCurrent(link: NavLink): boolean {
    const isClient = this.auth.role() === 'Cliente';
    const current = navKey(this.router.parseUrl(this.url()), isClient);
    if (link.anyView) return current.startsWith(INBOX_KEY);
    const target = this.router.createUrlTree([link.path], { queryParams: link.params });
    return current === navKey(target, isClient);
  }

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
