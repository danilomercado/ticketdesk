import { CommentItem, TicketDetail } from './ticket.model';

// Datos de prueba de los specs del detalle. Las fechas son locales para no depender del huso.
export const at = (day: number, hour: number, minute: number, year = new Date().getFullYear()) =>
  new Date(year, 0, day, hour, minute).toISOString();

export const detail = (changes: Partial<TicketDetail> = {}): TicketDetail => ({
  id: 12,
  title: 'La factura electrónica rechaza CUIT con guiones',
  status: 'EnProgreso',
  priority: 'Critica',
  systemCode: 'FACT',
  systemName: 'Facturación',
  systemId: 1,
  company: 'Distribuidora Paraná Sur',
  createdById: 7,
  createdByName: 'Pablo Giménez',
  assignedToId: 3,
  assignedToName: 'Lucía Ferreyra',
  createdAt: at(18, 9, 41),
  updatedAt: at(18, 10, 31),
  firstResponseAt: null,
  lastReplyAt: at(18, 10, 31),
  waitingMinutes: 12,
  slaMinutes: 60,
  description: 'No deja confirmar.',
  rowVersion: 'AAAAAAAAAAA=',
  history: [],
  ...changes,
});

export const comment = (changes: Partial<CommentItem> = {}): CommentItem => ({
  id: 1,
  body: 'Lo reproduzco.',
  isInternal: false,
  authorId: 3,
  authorName: 'Lucía Ferreyra',
  authorRole: 'Tecnico',
  createdAt: at(18, 10, 31),
  ...changes,
});
