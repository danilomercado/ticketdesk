import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { safeReturnUrl } from '../../features/auth/return-url';
import { AuthService } from '../auth/auth.service';
import { homeUrl } from '../auth/home-url';

// Los guards solo evitan mostrar pantallas; los datos los protege la API.
export const authGuard: CanActivateFn = (_route, state) => {
  const router = inject(Router);
  return (
    inject(AuthService).isLoggedIn() ||
    router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } })
  );
};

/** /login con la sesión iniciada: sigue al returnUrl interno o al inicio del rol. */
export const guestGuard: CanActivateFn = (route) => {
  const router = inject(Router);
  const role = inject(AuthService).role();
  if (!role) return true;
  return router.parseUrl(safeReturnUrl(route.queryParamMap.get('returnUrl')) ?? homeUrl(role));
};
