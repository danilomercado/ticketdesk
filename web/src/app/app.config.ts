import { provideHttpClient } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { catchError, of } from 'rxjs';
import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(),
    // Recupera la sesión con la cookie. Si falla, la app arranca igual, sin sesión.
    provideAppInitializer(() =>
      inject(AuthService)
        .refresh()
        .pipe(catchError(() => of(undefined))),
    ),
  ],
};
