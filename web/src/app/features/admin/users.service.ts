import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, Subject, tap } from 'rxjs';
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

/** Campos comunes al alta y la edición. La empresa solo viaja para un cliente. */
export interface UserRequest {
  name: string;
  email: string;
  role: Role;
  company?: string;
}

export interface CreateUserRequest extends UserRequest {
  password: string;
}

export interface UpdateUserRequest extends UserRequest {
  isActive: boolean;
}

@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly http = inject(HttpClient);
  private readonly changed = new Subject<void>();
  /** Algo cambió en los usuarios: el listado vuelve a pedirse. */
  readonly changes = this.changed.asObservable();

  list(query: UserQuery): Observable<UserListResponse> {
    return this.http.get<UserListResponse>('/api/users', { params: { ...query } });
  }

  create(user: CreateUserRequest): Observable<UserItem> {
    return this.notify(this.http.post<UserItem>('/api/users', user));
  }

  update(id: number, user: UpdateUserRequest): Observable<UserItem> {
    return this.notify(this.http.put<UserItem>(`/api/users/${id}`, user));
  }

  /** Baja lógica: el usuario queda inactivo y se le cierran las sesiones. */
  deactivate(id: number): Observable<void> {
    return this.notify(this.http.delete<void>(`/api/users/${id}`));
  }

  /** Contraseña nueva para otro usuario; le cierra las sesiones. El listado no cambia, así que no avisa. */
  resetPassword(id: number, password: string): Observable<void> {
    return this.http.put<void>(`/api/users/${id}/password`, { password });
  }

  private notify<T>(request: Observable<T>): Observable<T> {
    return request.pipe(tap(() => this.changed.next()));
  }
}
