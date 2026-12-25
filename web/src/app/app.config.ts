import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import {
  provideRouter,
  RedirectCommand,
  Router,
  withComponentInputBinding,
  withNavigationErrorHandler,
} from '@angular/router';
import { catchError, of } from 'rxjs';
import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { errorInterceptor } from './core/interceptors/error.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      // Una pantalla perezosa que no se descarga, o una URL que no se puede resolver. La barra de
      // direcciones no cambia: recargar vuelve a intentar lo pedido.
      withNavigationErrorHandler(
        (error) =>
          new RedirectCommand(
            inject(Router).createUrlTree(['/error-de-carga'], { queryParams: { url: error.url } }),
            { skipLocationChange: true },
          ),
      ),
    ),
    // errorInterceptor va primero para que authInterceptor vea la respuesta cruda.
    provideHttpClient(withInterceptors([errorInterceptor, authInterceptor])),
    // Recupera la sesión con la cookie. Si falla, la app arranca igual, sin sesión.
    provideAppInitializer(() =>
      inject(AuthService)
        .refresh()
        .pipe(catchError(() => of(undefined))),
    ),
  ],
};
