import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { TicketListQuery } from '../../shared/ticket-views';
import {
  AssignableUser,
  CommentItem,
  SystemItem,
  TicketCounts,
  TicketDetail,
  TicketListResponse,
  TicketRequest,
  UpdateTicketRequest,
} from './ticket.model';

@Injectable({ providedIn: 'root' })
export class TicketsService {
  private readonly http = inject(HttpClient);

  list(query: TicketListQuery): Observable<TicketListResponse> {
    // Los arreglos viajan como parámetros repetidos (status=A&status=B).
    return this.http.get<TicketListResponse>('/api/tickets', { params: { ...query } });
  }

  get(id: number): Observable<TicketDetail> {
    return this.http.get<TicketDetail>(`/api/tickets/${id}`);
  }

  comments(id: number): Observable<CommentItem[]> {
    return this.http.get<CommentItem[]>(`/api/tickets/${id}/comments`);
  }

  counts(): Observable<TicketCounts> {
    return this.http.get<TicketCounts>('/api/tickets/counts');
  }

  create(ticket: TicketRequest): Observable<TicketDetail> {
    return this.http.post<TicketDetail>('/api/tickets', ticket);
  }

  update(id: number, ticket: UpdateTicketRequest): Observable<TicketDetail> {
    return this.http.put<TicketDetail>(`/api/tickets/${id}`, ticket);
  }

  assignees(): Observable<AssignableUser[]> {
    return this.http.get<AssignableUser[]>('/api/users/assignable');
  }

  systems(): Observable<SystemItem[]> {
    return this.http.get<SystemItem[]>('/api/systems');
  }
}
