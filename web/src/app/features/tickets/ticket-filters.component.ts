import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnChanges,
  output,
  SimpleChanges,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { LucideChevronDown, LucideDynamicIcon, LucideSearch, LucideX } from '@lucide/angular';
import {
  debounceTime,
  distinctUntilChanged,
  filter,
  map,
  startWith,
  Subject,
  switchMap,
} from 'rxjs';
import { ShortcutsService } from '../../shared/shortcuts.service';
import { TICKET_PRIORITY, TicketPriority } from '../../shared/ticket-meta';
import { StatusChoice, TICKET_VIEWS, TicketFilter, withStatus } from '../../shared/ticket-views';
import { SystemItem } from './ticket.model';

const STATUS_LABELS = {
  activos: 'activos',
  Abierto: 'abiertos',
  EnProgreso: 'en progreso',
  EnEspera: 'en espera',
  Resuelto: 'resueltos',
  Cerrado: 'cerrados',
  todos: 'todos',
} satisfies Record<StatusChoice, string>;

const toOptions = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));
const STATUS_OPTIONS = toOptions(STATUS_LABELS);
const PRIORITY_OPTIONS = [
  { value: '', label: 'todas' },
  ...Object.entries(TICKET_PRIORITY).map(([value, { label }]) => ({
    value,
    label: label.toLowerCase(),
  })),
];

type ChipKey = 'status' | 'priority' | 'systemId';

const clean = (text: string) => text.trim().slice(0, 100).trim();

// parseTicketFilter arma las claves siempre en el mismo orden.
const searchScope = (filter: TicketFilter) =>
  JSON.stringify({ ...filter, page: undefined, sel: undefined });

/** Cabecera de la bandeja: orden, búsqueda y chips. Muestra la URL y pide los cambios. */
@Component({
  selector: 'app-ticket-filters',
  imports: [LucideDynamicIcon, ReactiveFormsModule],
  templateUrl: './ticket-filters.component.html',
  styleUrl: './ticket-filters.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketFiltersComponent implements OnChanges {
  readonly filter = input.required<TicketFilter>();
  readonly systems = input.required<SystemItem[] | null | undefined>();
  readonly systemName = input.required<string | null>();
  readonly changed = output<Partial<TicketFilter>>();
  readonly searched = output<string>();

  private readonly router = inject(Router);
  protected readonly shortcuts = inject(ShortcutsService);
  protected readonly search = new FormControl('', { nonNullable: true });
  /** La búsqueda que se acaba de pedir: cuando vuelve en la URL no se toca el campo. */
  private typed?: string;
  /** La URL cambió por otra cosa: se descarta la búsqueda pendiente. */
  private readonly external = new Subject<void>();

  constructor() {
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
        this.searched.emit(q);
      });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['filter']) return;
    // Paginar o elegir un ticket no es otra búsqueda: lo que se está escribiendo sigue en pie.
    const previous: TicketFilter | undefined = changes['filter'].previousValue;
    if (previous && searchScope(previous) === searchScope(this.filter())) return;
    const q = this.filter().q ?? '';
    const own = q === this.typed;
    this.typed = undefined;
    if (own) return;
    this.external.next();
    // Si ya dice lo mismo no se reescribe: se perderían los espacios y el cursor.
    if (clean(this.search.value) !== q) this.search.setValue(q, { emitEvent: false });
  }

  protected readonly chips = computed(() => {
    const { view, status, priority, systemId } = this.filter();
    const systems = [
      { value: '', label: 'todos' },
      ...(this.systems() ?? []).map(({ id, name }) => ({ value: String(id), label: name })),
    ];
    const system = String(systemId ?? '');
    // Un sistema de la URL que no está en la lista (o que todavía no llegó) igual se muestra.
    if (!systems.some((option) => option.value === system)) {
      const unknown = this.systems() === undefined ? '…' : `#${system}`;
      systems.push({ value: system, label: this.systemName() ?? unknown });
    }
    const chip = (
      key: ChipKey,
      name: string,
      options: { value: string; label: string }[],
      value: string,
      none: string,
      removable: boolean,
    ) => {
      const label = options.find((option) => option.value === value)!.label;
      return { key, name, options, value, none, removable, label };
    };
    return [
      chip(
        'status',
        'Estado',
        STATUS_OPTIONS,
        status ?? TICKET_VIEWS[view].statuses[0],
        'activos',
        status !== undefined,
      ),
      chip('priority', 'Prioridad', PRIORITY_OPTIONS, priority ?? '', '', priority !== undefined),
      chip('systemId', 'Sistema', systems, system, '', systemId !== undefined),
    ];
  });

  protected choose(key: ChipKey, value: string): void {
    if (key === 'status') {
      this.emit(withStatus(this.filter().view, value as StatusChoice));
    } else if (key === 'priority') {
      this.emit({ priority: (value as TicketPriority) || undefined });
    } else {
      this.emit({ systemId: value ? Number(value) : undefined });
    }
  }

  protected sortBy(value: string): void {
    this.emit({ sort: value === 'newest' ? 'newest' : undefined });
  }

  // Lo escrito que todavía esperaba los 300 ms viaja con el cambio y no se pierde.
  private emit(patch: Partial<TicketFilter>): void {
    this.changed.emit({ ...patch, q: clean(this.search.value) || undefined });
  }

  protected readonly downIcon = LucideChevronDown;
  protected readonly searchIcon = LucideSearch;
  protected readonly removeIcon = LucideX;
}
