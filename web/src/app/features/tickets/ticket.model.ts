import type { Role } from '../../core/auth/auth.model';
import { TicketPriority, TicketStatus } from '../../shared/ticket-meta';

/** Fila de la bandeja: espejo de TicketListItem (api/TicketDesk.Api/Dtos/TicketDtos.cs). */
export interface TicketListItem {
  id: number;
  title: string;
  status: TicketStatus;
  priority: TicketPriority;
  systemCode: string;
  systemName: string;
  company: string | null;
  createdByName: string;
  assignedToId: number | null;
  assignedToName: string | null;
  createdAt: string;
  updatedAt: string;
  lastReplyAt: string | null;
  waitingMinutes: number | null;
  slaMinutes: number;
}

export interface TicketListResponse {
  items: TicketListItem[];
  page: number;
  pageSize: number;
  total: number;
}

/** GET /api/tickets/counts: cantidades visibles para quien pregunta. */
export interface TicketCounts {
  active: number;
  mine: number;
  unassigned: number;
  overdue: number;
  waiting: number;
  resolved: number;
  systems: { systemId: number; count: number }[];
}

export interface SystemItem {
  id: number;
  code: string;
  name: string;
}

/** GET /api/tickets/{id}: la fila más lo que solo se ve al abrir el ticket. */
export interface TicketDetail extends TicketListItem {
  description: string;
  systemId: number;
  createdById: number;
  firstResponseAt: string | null;
  rowVersion: string;
  history: { from: TicketStatus; to: TicketStatus; changedByName: string; changedAt: string }[];
}

/** GET /api/users/assignable. */
export interface AssignableUser {
  id: number;
  name: string;
}

/** Cuerpo del alta (TicketRequest). Un Cliente no manda `assignedToId`. */
export interface TicketRequest {
  title: string;
  description: string;
  priority: TicketPriority;
  systemId: number;
  assignedToId?: number | null;
}

/** Cuerpo de la edición (UpdateTicketRequest): suma la versión que se leyó. */
export interface UpdateTicketRequest extends TicketRequest {
  rowVersion: string;
}

/** Cuerpo de un comentario nuevo (CommentRequest). */
export interface CommentRequest {
  body: string;
  isInternal: boolean;
}

/** Un mensaje de la conversación (CommentItem en CommentDtos.cs). */
export interface CommentItem {
  id: number;
  body: string;
  isInternal: boolean;
  authorId: number;
  authorName: string;
  authorRole: Role;
  createdAt: string;
}
