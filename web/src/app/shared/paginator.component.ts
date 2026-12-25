import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { LucideChevronLeft, LucideChevronRight, LucideDynamicIcon } from '@lucide/angular';

// Hasta 7 páginas van todas; con más, la primera, la última y las vecinas de la actual.
function pageItems(page: number, last: number): (number | null)[] {
  const all = Array.from({ length: last }, (_, i) => i + 1);
  if (last <= 7) return all;
  const shown = all.filter((n) => n === 1 || n === last || Math.abs(n - page) <= 1);
  return shown.flatMap((n, i) => {
    const gap = n - (shown[i - 1] ?? 0);
    // Un hueco de una sola página se escribe con su número; los más grandes, con puntos.
    if (gap === 2) return [n - 1, n];
    return gap > 2 ? [null, n] : [n];
  });
}

/**
 * Pie de un listado paginado en el servidor: rango, anterior y siguiente; con `numbered`, rango,
 * números de página y siguiente.
 */
@Component({
  selector: 'app-paginator',
  imports: [LucideDynamicIcon],
  host: { '[class.pager]': '!numbered()', '[class.numbered]': 'numbered()' },
  // aria-disabled y no disabled: el botón enfocado no pierde el foco en los extremos ni al cargar.
  template: `
    <span class="num">{{ range() }}</span>
    @if (numbered()) {
      <span class="pager" role="group" aria-label="Páginas">
        @for (item of items(); track item ?? -$index) {
          @if (item === null) {
            <span aria-hidden="true">…</span>
          } @else {
            <button
              class="btn"
              type="button"
              [attr.aria-label]="'Página ' + item"
              [attr.aria-current]="item === page() ? 'page' : null"
              (click)="item !== page() && pageChange.emit(item)"
            >
              {{ item }}
            </button>
          }
        }
        <button
          class="btn btn-icon"
          type="button"
          aria-label="Página siguiente"
          [attr.aria-disabled]="!hasNext()"
          (click)="hasNext() && pageChange.emit(page() + 1)"
        >
          <svg class="i" [lucideIcon]="nextIcon"></svg>
        </button>
      </span>
    } @else {
      <button
        class="btn btn-ghost btn-icon"
        type="button"
        aria-label="Página anterior"
        [attr.aria-disabled]="!hasPrevious()"
        (click)="hasPrevious() && pageChange.emit(page() - 1)"
      >
        <svg class="i" [lucideIcon]="prevIcon"></svg>
      </button>
      <button
        class="btn btn-ghost btn-icon"
        type="button"
        aria-label="Página siguiente"
        [attr.aria-disabled]="!hasNext()"
        (click)="hasNext() && pageChange.emit(page() + 1)"
      >
        <svg class="i" [lucideIcon]="nextIcon"></svg>
      </button>
    }
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    :host(.numbered) {
      flex: 1;
      flex-wrap: wrap;
      gap: 8px;
    }
    .btn[aria-disabled='true'] {
      opacity: 0.5;
      cursor: not-allowed;
      background: transparent;
      transform: none;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PaginatorComponent {
  readonly page = input.required<number>();
  readonly pageSize = input.required<number>();
  /** null mientras no se sabe: sin rango y sin páginas a las que ir. */
  readonly total = input.required<number | null>();
  readonly numbered = input(false, { transform: booleanAttribute });
  readonly pageChange = output<number>();

  protected readonly range = computed(() => {
    const total = this.total();
    if (total === null) return '';
    const first = Math.min((this.page() - 1) * this.pageSize() + 1, total);
    return `${first}–${Math.min(this.page() * this.pageSize(), total)} de ${total}`;
  });
  protected readonly hasPrevious = computed(() => this.total() !== null && this.page() > 1);
  protected readonly hasNext = computed(() => this.page() * this.pageSize() < (this.total() ?? 0));

  protected readonly items = computed(() => {
    const total = this.total();
    if (total === null) return [];
    return pageItems(this.page(), Math.max(1, Math.ceil(total / this.pageSize())));
  });

  protected readonly prevIcon = LucideChevronLeft;
  protected readonly nextIcon = LucideChevronRight;
}
