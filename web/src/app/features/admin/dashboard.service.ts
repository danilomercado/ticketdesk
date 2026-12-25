import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { TicketPriority } from '../../shared/ticket-meta';
import { TicketListItem } from '../tickets/ticket.model';

/** Cantidad de tickets activos por estado. */
export interface ActiveCounts {
  abierto: number;
  enProgreso: number;
  enEspera: number;
}

export interface SystemRow extends ActiveCounts {
  systemId: number;
  code: string;
  name: string;
  resuelto: number;
}

/** GET /api/dashboard/summary: espejo de Dtos/DashboardDtos.cs. */
export interface DashboardSummary {
  generatedAt: string;
  days: number;
  overdue: {
    count: number;
    byPriority: { priority: TicketPriority; count: number }[];
    items: TicketListItem[];
  };
  unassigned: ActiveCounts & { count: number; oldestCreatedAt: string | null };
  medianFirstResponseMinutes: number | null;
  resolved: number;
  reopened: number;
  systems: SystemRow[];
  load: (ActiveCounts & { id: number; name: string })[];
}

export type Period = 7 | 30;

@Injectable({ providedIn: 'root' })
export class DashboardService {
  private readonly http = inject(HttpClient);

  summary(days: Period): Observable<DashboardSummary> {
    return this.http.get<DashboardSummary>('/api/dashboard/summary', { params: { days } });
  }
}
