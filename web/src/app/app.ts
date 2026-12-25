import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  inject,
  Injector,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { ToastComponent } from './shared/toast.component';

@Component({
  imports: [RouterOutlet, ToastComponent],
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<router-outlet /><app-toast />',
})
export class App {
  // Al cambiar de pantalla, lo enfocado suele desaparecer y el foco cae en body: pasa al contenido.
  // Vive en la raíz para cubrir también el shell recién creado después del login.
  constructor() {
    const injector = inject(Injector);
    let previous: string | null = null;
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(({ urlAfterRedirects }) => {
        // Los query params solos no son otra pantalla.
        const path = urlAfterRedirects.split(/[?#]/)[0];
        // La primera navegación es la carga de la página: ahí el foco no se mueve.
        const changed = previous !== null && previous !== path;
        previous = path;
        if (!changed) return;
        afterNextRender(
          () => {
            // Un link, el menú o un campo que conservan el foco no se tocan.
            if (document.activeElement === document.body) document.getElementById('main')?.focus();
          },
          { injector },
        );
      });
  }
}
