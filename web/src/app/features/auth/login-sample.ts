// Las cinco filas ilustrativas del login (data-rows="sample" en design/shell.js). Son decorativas y
// no dependen de la API.
import { TicketListItem } from '../tickets/ticket.model';

// Solo lo que la fila muestra; el resto se completa abajo con valores neutros.
type Sample = Pick<
  TicketListItem,
  'id' | 'title' | 'systemCode' | 'priority' | 'status' | 'company' | 'assignedToName'
> & { waiting: number; sla: number; replied: boolean };

// prettier-ignore
const SAMPLES: Sample[] = [
  { id: 1291, title: 'No imprime el remito con más de 40 ítems', systemCode: 'STK', priority: 'Alta', status: 'Abierto', company: 'Transportes Ribera', assignedToName: null, waiting: 95, sla: 120, replied: false },
  { id: 1287, title: 'La factura electrónica rechaza CUIT con guiones', systemCode: 'FACT', priority: 'Critica', status: 'EnProgreso', company: 'Distribuidora Paraná Sur', assignedToName: 'Lucía Ferreyra', waiting: 12, sla: 60, replied: true },
  { id: 1286, title: 'No exporta el libro IVA ventas a Excel', systemCode: 'FACT', priority: 'Alta', status: 'Abierto', company: 'Cooperativa Agrovial', assignedToName: null, waiting: 160, sla: 120, replied: false },
  { id: 1284, title: 'Error 500 al aprobar vacaciones de más de 14 días', systemCode: 'RRHH', priority: 'Alta', status: 'EnEspera', company: 'Transportes Ribera', assignedToName: 'Tomás Rinaldi', waiting: 130, sla: 480, replied: true },
  { id: 1281, title: 'Agregar filtro por depósito en el reporte de stock', systemCode: 'STK', priority: 'Media', status: 'EnProgreso', company: 'Distribuidora Paraná Sur', assignedToName: 'Lucía Ferreyra', waiting: 300, sla: 1440, replied: true },
];

export const LOGIN_SAMPLE: TicketListItem[] = SAMPLES.map(({ waiting, sla, replied, ...row }) => ({
  ...row,
  waitingMinutes: waiting,
  slaMinutes: sla,
  lastReplyAt: replied ? '2026-01-01T00:00:00Z' : null,
  updatedAt: '2026-01-01T00:00:00Z',
  createdAt: '2026-01-01T00:00:00Z',
  createdByName: '',
  systemName: '',
  assignedToId: null,
}));
