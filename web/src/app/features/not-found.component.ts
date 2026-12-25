import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideDynamicIcon, LucideSearchX } from '@lucide/angular';

// El diseño no tiene esta pantalla: usa el estado vacío de design/estados.html.
@Component({
  selector: 'app-not-found',
  imports: [LucideDynamicIcon, RouterLink],
  template: `
    <div class="empty">
      <svg class="i" [lucideIcon]="icon"></svg>
      <h1>No encontramos esta página</h1>
      <p>Puede que el enlace esté mal o que ya no exista.</p>
      <a class="btn" routerLink="/tickets">Volver a la bandeja</a>
    </div>
  `,
  // El h1 de la pantalla, con la medida del título de .empty.
  styles: `
    h1 {
      font-size: var(--fs-lg);
      font-weight: 600;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotFoundComponent {
  protected readonly icon = LucideSearchX;
}
