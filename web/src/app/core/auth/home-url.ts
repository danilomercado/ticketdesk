import { Role } from './auth.model';

/** A dónde entra cada rol: después del login, en "/" y al abrir /login con la sesión iniciada. */
export const homeUrl = (role: Role) => (role === 'Admin' ? '/admin/tablero' : '/tickets');
