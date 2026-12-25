import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';

/** La ruta declara en `data.role` el único rol que puede verla; va debajo de authGuard. */
export const roleGuard: CanActivateFn = (route) => {
  const router = inject(Router);
  return inject(AuthService).role() === route.data['role'] || router.createUrlTree(['/tickets']);
};
