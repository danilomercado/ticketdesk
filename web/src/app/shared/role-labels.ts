import type { Role } from '../core/auth/auth.model';

/** Cómo se escribe cada rol en la pantalla. */
export const ROLE_LABELS: Record<Role, string> = {
  Cliente: 'Cliente',
  Tecnico: 'Técnico',
  Admin: 'Admin',
};
