import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import type { Role } from '../../core/auth/auth.model';

/** Un usuario del listado: espejo de Dtos/UserDtos.cs. */
export interface UserItem {
  id: number;
  name: string;
  email: string;
  role: Role;
  company: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
}

export interface UserListResponse {
  items: UserItem[];
  page: number;
  pageSize: number;
  total: number;
  /** Totales por rol de todos los usuarios, sin importar los filtros. */
  counts: { clientes: number; tecnicos: number; admins: number };
}

export interface UserQuery {
  role?: Role;
  q?: string;
  page?: number;
  pageSize: number;
}

@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly http = inject(HttpClient);

  list(query: UserQuery): Observable<UserListResponse> {
    return this.http.get<UserListResponse>('/api/users', { params: { ...query } });
  }
}
