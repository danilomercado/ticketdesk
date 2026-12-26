import { ChangeDetectionStrategy, Component, inject, InjectionToken } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { LucideDynamicIcon, LucideRotateCw, LucideTriangleAlert } from '@lucide/angular';
import { safeReturnUrl } from './auth/return-url';

/** Carga completa de una URL: el navegador vuelve a pedir lo que no pudo descargar. */
export const ASSIGN_LOCATION = new InjectionToken<(url: string) => void>('assignLocation', {
  factory: () => (url) => location.assign(url),
});

// No es perezoso: tiene que poder mostrarse cuando falla la red.
@Component({
  selector: 'app-load-error',
  imports: [LucideDynamicIcon],
  template: `
    <main>
      <div class="alert" role="alert">
        <svg class="i" [lucideIcon]="alertIcon"></svg>
        <div>
          <h1>No pudimos cargar la pantalla</h1>
          <span>Revisá tu conexión y volvé a intentar.</span>
        </div>
        <button class="btn" type="button" (click)="retry()">
          <svg class="i" [lucideIcon]="retryIcon"></svg>Reintentar
        </button>
      </div>
    </main>
  `,
  styles: `
    :host {
      display: block;
      max-width: 560px;
      margin: 0 auto;
      padding: 48px 16px;
    }
    /* El h1 de la pantalla, con el aspecto del título de una alerta. */
    h1 {
      font: inherit;
      font-weight: bolder;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoadErrorComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly assign = inject(ASSIGN_LOCATION);
  protected readonly alertIcon = LucideTriangleAlert;
  protected readonly retryIcon = LucideRotateCw;

  protected retry(): void {
    // La URL llega por query param: solo se sigue si es interna.
    this.assign(safeReturnUrl(this.route.snapshot.queryParamMap.get('url')) ?? '/');
  }
}
