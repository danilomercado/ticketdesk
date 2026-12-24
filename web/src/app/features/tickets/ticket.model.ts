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
