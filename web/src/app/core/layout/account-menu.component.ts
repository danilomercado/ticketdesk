import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  linkedSignal,
  output,
  viewChild,
} from '@angular/core';
import { LucideDynamicIcon, LucideLogOut } from '@lucide/angular';

let nextId = 0;

/**
 * Avatar que abre la cuenta: datos, lo que proyecte el shell y "Salir". Es una lista de links y un
 * botón, no un role="menu" (que exigiría navegar con flechas).
 */
@Component({
  selector: 'app-account-menu',
  imports: [LucideDynamicIcon],
  template: `
    <button
      #trigger
      class="trigger"
      type="button"
      [attr.aria-label]="'Cuenta de ' + name()"
      [attr.aria-expanded]="open()"
      [attr.aria-controls]="panelId"
      (click)="open.set(!open())"
    >
      <span class="av" aria-hidden="true">{{ initials() }}</span>
    </button>
    <!-- tabindex: un clic en el texto deja el foco adentro y no cuenta como salir. -->
    <div class="panel" [id]="panelId" [hidden]="!open()" tabindex="-1">
      <p class="who">
        {{ name() }}<small>{{ roleLabel() }}</small>
      </p>
      <ng-content />
      <button class="btn" type="button" [disabled]="leaving()" (click)="leave.emit()">
        <svg class="i" [lucideIcon]="logoutIcon"></svg>Salir
      </button>
    </div>
  `,
  styles: `
    :host {
      display: flex;
    }
    .trigger {
      position: relative;
      display: flex;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: none;
      cursor: pointer;
    }
    /* position: fixed, para que no lo recorte el overflow de la barra lateral. */
    .panel {
      position: fixed;
      display: flex;
      flex-direction: column;
      gap: 14px;
      width: 240px;
      max-width: calc(100vw - 16px);
      padding: 12px 8px;
      overflow-y: auto;
      overscroll-behavior: contain;
      box-shadow: 0 16px 48px rgba(23, 25, 30, 0.18);
      font-size: var(--fs-md);
    }
    .panel[hidden] {
      display: none;
    }
    :host(.from-side) .panel {
      left: calc(var(--side-w) + 4px);
      bottom: 8px;
      max-height: calc(100dvh - 16px);
    }
    /* 52 px de la barra superior y 57 de las pestañas, con aire: el menú no llega a taparse. */
    :host(.from-top) .panel {
      top: 56px;
      right: 8px;
      width: 280px;
      max-height: calc(100dvh - 56px - 65px - env(safe-area-inset-bottom));
    }
    .who {
      padding: 0 8px;
      font-weight: 600;
    }
    .who small {
      display: block;
      font-weight: 400;
      font-size: var(--fs-sm);
      color: var(--ink-3);
    }
    /* Que el flex no aplaste el botón cuando el contenido no entra. */
    .btn {
      flex: none;
    }
    /* La barra superior es fija: sin esto, el scroll-padding de la página la desplaza al enfocarlo. */
    @media (max-width: 760px) {
      :host(.from-top) .trigger {
        scroll-margin-top: -56px;
      }
    }
    @media (pointer: coarse) {
      .trigger::after {
        content: '';
        position: absolute;
        inset: -10px;
      }
    }
  `,
  host: {
    '(focusout)': 'onFocusOut($event)',
    '(document:click)': 'onDocumentClick($event)',
    '(document:keydown.escape)': 'onEscape()',
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountMenuComponent {
  readonly name = input.required<string>();
  readonly initials = input.required<string>();
  readonly roleLabel = input.required<string>();
  readonly leaving = input(false);
  readonly leave = output<void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  /** Si "Salir" falla (leaving vuelve a false) se cierra, para no quedar debajo del aviso. */
  protected readonly open = linkedSignal<boolean, boolean>({
    source: this.leaving,
    computation: (leaving, previous) => (previous?.source && !leaving ? false : !!previous?.value),
  });
  protected readonly panelId = `account-menu-${nextId++}`;
  protected readonly logoutIcon = LucideLogOut;

  protected onEscape(): void {
    if (this.open()) this.closeAndRefocus();
  }

  /** Sin destino (botón que se deshabilita, clic en la nada) no cierra: eso lo ve el clic. */
  protected onFocusOut(event: FocusEvent): void {
    const next = event.relatedTarget as Node | null;
    if (next && !this.host.nativeElement.contains(next)) this.open.set(false);
  }

  protected onDocumentClick(event: Event): void {
    if (!this.open()) return;
    const target = event.target as Element;
    if (!this.host.nativeElement.contains(target)) this.open.set(false);
    else if (target.closest('a')) this.closeAndRefocus();
  }

  private closeAndRefocus(): void {
    this.open.set(false);
    this.trigger().nativeElement.focus();
  }
}
