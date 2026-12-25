import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { LucideCheck, LucideDynamicIcon, LucideX } from '@lucide/angular';
import { ToastService } from './toast.service';

const DURATION_MS = 5000;

/** El aviso de design/estados.html. Vive en la raíz: sobrevive a los cambios de pantalla. */
@Component({
  selector: 'app-toast',
  imports: [LucideDynamicIcon],
  template: `
    <!-- La región existe siempre: así el lector de pantalla anuncia lo que entra. -->
    <div role="status">
      @if (toasts.message(); as message) {
        <div
          class="toast"
          (mouseenter)="hovered.set(true)"
          (mouseleave)="hovered.set(false)"
          (focusin)="focused.set(true)"
          (focusout)="focused.set(false)"
        >
          <svg class="i" [lucideIcon]="checkIcon"></svg>
          <span>{{ message.text }}</span>
          <button type="button" aria-label="Cerrar aviso" (click)="close()">
            <svg class="i" [lucideIcon]="closeIcon"></svg>
          </button>
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      position: fixed;
      right: 16px;
      bottom: 16px;
      z-index: 30;
      max-width: calc(100vw - 32px);
    }
    button {
      display: flex;
      padding: 4px;
      margin: -4px -6px -4px 0;
      border: 0;
      border-radius: var(--r-sm);
      background: none;
      color: #fff;
      cursor: pointer;
    }
    button:focus-visible {
      outline-color: #fff;
    }
    @media (max-width: 760px) {
      /* Arriba, bajo la barra superior (52 px): abajo taparía "Responder". */
      :host {
        top: calc(60px + env(safe-area-inset-top));
        bottom: auto;
      }
    }
    @media (pointer: coarse) {
      button {
        padding: 12px;
        margin: -12px -14px -12px -6px;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToastComponent {
  protected readonly toasts = inject(ToastService);
  protected readonly hovered = signal(false);
  protected readonly focused = signal(false);
  protected readonly checkIcon = LucideCheck;
  protected readonly closeIcon = LucideX;

  constructor() {
    // Con el mouse o el foco encima no se va; al salir, la cuenta vuelve a empezar.
    effect((onCleanup) => {
      if (!this.toasts.message() || this.hovered() || this.focused()) return;
      const timer = setTimeout(() => this.toasts.close(), DURATION_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected close(): void {
    // Al quitarse el aviso no hay mouseleave ni focusout.
    this.hovered.set(false);
    this.focused.set(false);
    this.toasts.close();
    document.getElementById('main')?.focus();
  }
}
