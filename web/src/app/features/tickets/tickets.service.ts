import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, Subject, tap } from 'rxjs';
import { TicketStatus } from '../../shared/ticket-meta';
import { TicketListQuery } from '../../shared/ticket-views';
import {
  AssignableUser,
  CommentItem,
  CommentRequest,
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
  private readonly changed = new Subject<void>();
  /** Algo cambió en los tickets: el shell vuelve a pedir las cantidades. */
  readonly changes = this.changed.asObservable();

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
    return this.notify(this.http.post<TicketDetail>('/api/tickets', ticket));
  }

  update(id: number, ticket: UpdateTicketRequest): Observable<TicketDetail> {
    return this.notify(this.http.put<TicketDetail>(`/api/tickets/${id}`, ticket));
  }

  addComment(id: number, comment: CommentRequest): Observable<CommentItem> {
    return this.notify(this.http.post<CommentItem>(`/api/tickets/${id}/comments`, comment));
  }

  changeStatus(id: number, status: TicketStatus): Observable<TicketDetail> {
    return this.notify(this.http.patch<TicketDetail>(`/api/tickets/${id}/status`, { status }));
  }

  assign(id: number, assignedToId: number | null): Observable<TicketDetail> {
    const url = `/api/tickets/${id}/assignee`;
    return this.notify(this.http.patch<TicketDetail>(url, { assignedToId }));
  }

  delete(id: number): Observable<void> {
    return this.notify(this.http.delete<void>(`/api/tickets/${id}`));
  }

  assignees(): Observable<AssignableUser[]> {
    return this.http.get<AssignableUser[]>('/api/users/assignable');
  }

  systems(): Observable<SystemItem[]> {
    return this.http.get<SystemItem[]>('/api/systems');
  }

  private notify<T>(request: Observable<T>): Observable<T> {
    return request.pipe(tap(() => this.changed.next()));
  }
}
