import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { LucideChevronLeft, LucideChevronRight, LucideDynamicIcon } from '@lucide/angular';

/** Pie de un listado paginado en el servidor: rango, anterior y siguiente. */
@Component({
  selector: 'app-paginator',
  imports: [LucideDynamicIcon],
  host: { class: 'pager' },
  // aria-disabled y no disabled: el botón enfocado no pierde el foco en los extremos ni al cargar.
  template: `
    <span class="num">{{ range() }}</span>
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
  `,
  styles: `
    :host {
      display: flex;
      align-items: center;
      gap: 6px;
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
  readonly pageChange = output<number>();

  protected readonly range = computed(() => {
    const total = this.total();
    if (total === null) return '';
    const first = Math.min((this.page() - 1) * this.pageSize() + 1, total);
    return `${first}–${Math.min(this.page() * this.pageSize(), total)} de ${total}`;
  });
  protected readonly hasPrevious = computed(() => this.total() !== null && this.page() > 1);
  protected readonly hasNext = computed(() => this.page() * this.pageSize() < (this.total() ?? 0));

  protected readonly prevIcon = LucideChevronLeft;
  protected readonly nextIcon = LucideChevronRight;
}
