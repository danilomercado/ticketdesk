import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { toApiError } from '../http/api-error';
import { isProtectedApi } from './auth.interceptor';

export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return next(req).pipe(
    catchError((error: unknown) => {
      const apiError = toApiError(error);
      // Acá un 401 ya es definitivo: authInterceptor va por dentro y agotó el reintento.
      // Si queda una sesión, el 401 era de una anterior.
      if (apiError.status === 401 && isProtectedApi(req.url) && !auth.isLoggedIn()) {
        // Con una navegación en curso cuenta el destino: si el guard o "Salir" ya van al login,
        // no se navega otra vez.
        const url = router.currentNavigation()?.extractedUrl.toString() ?? router.url;
        if (!url.startsWith('/login')) {
          void router.navigate(['/login'], { queryParams: { returnUrl: url } });
        }
      }
      return throwError(() => apiError);
    }),
  );
};
