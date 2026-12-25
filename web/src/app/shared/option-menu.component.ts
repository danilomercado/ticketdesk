import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { LucideChevronDown, LucideDynamicIcon } from '@lucide/angular';

export interface MenuOption<T> {
  value: T;
  label: string;
  /** Punto de color (estados). */
  color?: string;
  /** Avatar (personas). */
  initials?: string;
}

// Ancho de la lista: con él se decide hacia qué lado abre.
const WIDTH = 220;
let nextId = 0;

/**
 * Botón que abre una lista para elegir. No es un <select>: en Windows las flechas cambiarían el
 * valor sin querer. Lo proyectado es lo que muestra el botón.
 */
@Component({
  selector: 'app-option-menu',
  imports: [LucideDynamicIcon],
  template: `
    <button
      #trigger
      class="btn"
      type="button"
      aria-haspopup="listbox"
      [attr.aria-label]="label()"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="open() ? listId : null"
      [attr.aria-disabled]="disabled()"
      (click)="open() ? close() : show()"
      (keydown.arrowdown)="$event.preventDefault(); show()"
    >
      <ng-content />
      <svg class="i" [lucideIcon]="downIcon"></svg>
    </button>
    @if (open()) {
      <!-- tabindex: un clic en un hueco de la lista no saca el foco del componente. -->
      <div class="popup" [class.to-end]="toEnd()" tabindex="-1">
        <ul role="listbox" [id]="listId" [attr.aria-label]="name()">
          @for (option of options(); track option.value) {
            <li
              #item
              role="option"
              tabindex="-1"
              [attr.aria-selected]="option.value === selected()"
              (click)="choose(option.value)"
              (keydown.enter)="activate($event, option.value)"
              (keydown.space)="activate($event, option.value)"
            >
              @if (option.color) {
                <span class="dot" [style.background]="option.color" aria-hidden="true"></span>
              }
              @if (option.initials) {
                <span class="av" aria-hidden="true">{{ option.initials }}</span>
              }
              {{ option.label }}
            </li>
          }
        </ul>
        @if (loading()) {
          <p role="status">Cargando…</p>
        }
        @if (failed()) {
          <p role="alert">No pudimos cargar la lista.</p>
          <button class="btn" type="button" (click)="retry()">Reintentar</button>
        }
      </div>
    }
  `,
  styleUrl: './option-menu.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(keydown)': 'onKey($event)',
    '(focusout)': 'onFocusOut($event)',
    '(document:click)': 'onDocumentClick($event)',
  },
})
export class OptionMenuComponent<T> {
  readonly options = input.required<MenuOption<T>[]>();
  readonly selected = input.required<T>();
  /** Nombre de la lista, y del botón junto con su valor. */
  readonly name = input.required<string>();
  readonly label = input.required<string>();
  readonly disabled = input(false);
  readonly loading = input(false);
  readonly failed = input(false);
  /** Al abrir (o reintentar): momento de pedir las opciones. */
  readonly opened = output<void>();
  readonly picked = output<T>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly items = viewChildren<ElementRef<HTMLLIElement>>('item');
  protected readonly open = signal(false);
  protected readonly toEnd = signal(false);
  private focusPending = false;
  protected readonly listId = `option-menu-${nextId++}`;
  protected readonly downIcon = LucideChevronDown;

  constructor() {
    // El foco entra a la lista cuando hay opciones: enseguida, o al llegar.
    afterRenderEffect(() => {
      const items = this.items();
      if (!this.focusPending || !items.length) return;
      this.focusPending = false;
      const current = this.options().findIndex((o) => o.value === this.selected());
      items[Math.max(current, 0)].nativeElement.focus();
    });
  }

  /** Público: un atajo de teclado puede abrirlo. */
  show(): void {
    if (this.disabled() || this.open()) return;
    const { left } = this.host.nativeElement.getBoundingClientRect();
    this.toEnd.set(left + WIDTH > window.innerWidth - 8);
    this.focusPending = true;
    this.open.set(true);
    this.opened.emit();
  }

  protected close(): void {
    this.open.set(false);
  }

  protected retry(): void {
    // "Reintentar" desaparece: el foco pasa al botón, así Escape sigue cerrando.
    this.trigger().nativeElement.focus();
    this.opened.emit();
  }

  protected choose(value: T): void {
    this.close();
    this.trigger().nativeElement.focus();
    if (value !== this.selected()) this.picked.emit(value);
  }

  protected activate(event: Event, value: T): void {
    // Sin esto, el Enter terminaría en un clic sobre el botón que recupera el foco.
    event.preventDefault();
    this.choose(value);
  }

  protected onKey(event: KeyboardEvent): void {
    if (!this.open()) return;
    const items = this.items().map((item) => item.nativeElement);
    const at = items.indexOf(event.target as HTMLLIElement);
    const moves: Record<string, number> = {
      ArrowDown: at + 1,
      ArrowUp: at - 1,
      Home: 0,
      End: items.length - 1,
    };
    if (event.key === 'Escape') {
      this.close();
      this.trigger().nativeElement.focus();
    } else if (event.key in moves && items.length) {
      items[Math.min(Math.max(moves[event.key], 0), items.length - 1)].focus();
    } else {
      return;
    }
    // Que no desplace la página, ni el Escape llegue más arriba.
    event.preventDefault();
    event.stopPropagation();
  }

  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && !this.host.nativeElement.contains(next)) this.close();
  }

  protected onDocumentClick(event: Event): void {
    if (this.open() && !this.host.nativeElement.contains(event.target as Node)) this.close();
  }
}
