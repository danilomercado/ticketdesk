import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { LucideCheck, LucideDynamicIcon, LucideTriangleAlert, LucideX } from '@lucide/angular';
import { ToastService } from './toast.service';

const DURATION_MS = 5000;

/** El aviso de design/estados.html. Vive en la raíz: sobrevive a los cambios de pantalla. */
@Component({
  selector: 'app-toast',
  imports: [LucideDynamicIcon],
  template: `
    <!-- Las regiones existen siempre: así el lector de pantalla anuncia lo que entra. -->
    <div role="alert">
      @for (error of toasts.errors(); track error) {
        <div class="toast">
          <svg class="i" [lucideIcon]="errorIcon"></svg>
          <span>{{ error.text }}</span>
          <button
            type="button"
            aria-label="Cerrar aviso"
            (mousedown)="$event.preventDefault()"
            (click)="dismiss(error)"
          >
            <svg class="i" [lucideIcon]="closeIcon"></svg>
          </button>
        </div>
      }
    </div>
    <div role="status">
      @if (notice(); as current) {
        <div
          class="toast"
          (mouseenter)="hovered.set(true)"
          (mouseleave)="hovered.set(false)"
          (focusin)="focused.set(true)"
          (focusout)="focused.set(false)"
        >
          <svg class="i" [lucideIcon]="checkIcon"></svg>
          <!-- Un nodo por aviso: repetir el texto también se anuncia. -->
          @for (item of [current]; track item.id) {
            <span>{{ item.text }}</span>
          }
          <button
            type="button"
            aria-label="Cerrar aviso"
            (mousedown)="$event.preventDefault()"
            (click)="close()"
          >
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
      display: flex;
      flex-direction: column;
      align-items: flex-end;
    }
    [role='alert'] {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 8px;
    }
    [role='alert']:not(:empty) + [role='status']:not(:empty) {
      margin-top: 8px;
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
  host: { '(focusin)': 'remember($event)' },
})
export class ToastComponent {
  protected readonly toasts = inject(ToastService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** Dónde estaba el foco antes de entrar a los avisos. */
  private previous: HTMLElement | null = null;
  private nextId = 0;
  // Con id propio, el @for no compara objetos y no advierte NG0956 al reemplazar un aviso.
  protected readonly notice = linkedSignal(() => {
    const message = this.toasts.message();
    return message && { id: ++this.nextId, text: message.text };
  });
  // Un aviso nuevo arranca de cero: el anterior pudo irse sin mouseleave ni focusout.
  protected readonly hovered = linkedSignal({
    source: this.toasts.message,
    computation: () => false,
  });
  protected readonly focused = signal(false);
  protected readonly checkIcon = LucideCheck;
  protected readonly closeIcon = LucideX;
  protected readonly errorIcon = LucideTriangleAlert;

  constructor() {
    // Con el mouse o el foco encima no se va; al salir, la cuenta vuelve a empezar.
    effect((onCleanup) => {
      if (!this.toasts.message() || this.hovered() || this.focused()) return;
      const timer = setTimeout(() => this.toasts.close(), DURATION_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected remember(event: FocusEvent): void {
    const from = event.relatedTarget as HTMLElement | null;
    if (!this.host.nativeElement.contains(from)) this.previous = from;
  }

  protected close(): void {
    // Al quitarse el aviso no hay mouseleave ni focusout.
    this.hovered.set(false);
    this.focused.set(false);
    this.restoreFocus();
    this.toasts.close();
  }

  protected dismiss(error: { text: string }): void {
    this.restoreFocus();
    this.toasts.dismiss(error);
  }

  /** Solo si el foco está en los avisos: con el mouse, quien escribe no se mueve. */
  private restoreFocus(): void {
    if (!this.host.nativeElement.contains(document.activeElement)) return;
    const target = this.previous?.isConnected ? this.previous : document.getElementById('main');
    target?.focus();
  }
}
