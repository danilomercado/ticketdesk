import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, of, switchMap, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';

/** La API propia, sin los endpoints que se autentican con contraseña o cookie. */
export const isProtectedApi = (url: string) =>
  url.startsWith('/api/') && !/^\/api\/auth\/(login|refresh|logout)(\?|$)/.test(url);

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isProtectedApi(req.url)) return next(req);

  const auth = inject(AuthService);
  const send = (token: string | null) =>
    next(token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req);
  const sent = auth.token();
  const sentBy = auth.user()?.id;

  return send(sent).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status !== 401) return throwError(() => error);

      // Si otro pedido ya renovó el token, no hace falta refrescar de nuevo.
      const renewed = auth.token() !== sent ? of(undefined) : auth.refresh();
      return renewed.pipe(
        switchMap(() => {
          const token = auth.token();
          // Sin sesión, o con la de otro usuario: el pedido no se repite.
          if (!token || (sentBy !== undefined && auth.user()?.id !== sentBy)) {
            return throwError(() => error);
          }
          return send(token).pipe(
            catchError((retryError: HttpErrorResponse) => {
              if (retryError.status === 401) auth.clearSession(token);
              return throwError(() => retryError);
            }),
          );
        }),
      );
    }),
  );
};
