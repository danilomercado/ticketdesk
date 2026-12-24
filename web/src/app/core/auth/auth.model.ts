// Espejo de los DTO de auth de la API (AuthDtos.cs).
export type Role = 'Cliente' | 'Tecnico' | 'Admin';

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  company: string | null;
}

export interface LoginResponse {
  accessToken: string;
  expiresAt: string;
  user: User;
}
