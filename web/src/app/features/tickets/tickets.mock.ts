// Datos de prueba: los tickets no cerrados de design/shell.js. Se borra en T4.4.
import { TicketPriority, TicketStatus } from '../../shared/ticket-meta';
import { TicketListItem } from './ticket.model';

const SYSTEMS = {
  FACT: 'Facturación',
  RRHH: 'Legajos',
  STK: 'Stock y depósitos',
  PORT: 'Portal de clientes',
  TES: 'Tesorería',
};

const CLIENTS = {
  ribera: { company: 'Transportes Ribera', createdByName: 'Marta Ríos' },
  parana: { company: 'Distribuidora Paraná Sur', createdByName: 'Pablo Giménez' },
  agrovial: { company: 'Cooperativa Agrovial', createdByName: 'Jorge Sosa' },
};

const AGENTS = {
  LF: { assignedToId: 1, assignedToName: 'Lucía Ferreyra' },
  TR: { assignedToId: 2, assignedToName: 'Tomás Rinaldi' },
  SB: { assignedToId: 3, assignedToName: 'Sofía Benítez' },
  none: { assignedToId: null, assignedToName: null },
};

interface Row {
  id: number;
  title: string;
  system: keyof typeof SYSTEMS;
  priority: TicketPriority;
  status: TicketStatus;
  agent: keyof typeof AGENTS;
  client: keyof typeof CLIENTS;
  /** Minutos sin respuesta; null en los resueltos, igual que la API. */
  waiting: number | null;
  sla: number;
  /** Nunca se le respondió al cliente. */
  noReply?: boolean;
  /** Última actualización de un resuelto: días atrás y hora. */
  updated?: [daysAgo: number, hour: number, minute: number];
}

// prettier-ignore
const ROWS: Row[] = [
  { id: 1291, title: 'No imprime el remito con más de 40 ítems', system: 'STK', priority: 'Alta', status: 'Abierto', agent: 'none', client: 'ribera', waiting: 95, sla: 120, noReply: true },
  { id: 1287, title: 'La factura electrónica rechaza CUIT con guiones', system: 'FACT', priority: 'Critica', status: 'EnProgreso', agent: 'LF', client: 'parana', waiting: 12, sla: 60 },
  { id: 1286, title: 'No exporta el libro IVA ventas a Excel', system: 'FACT', priority: 'Alta', status: 'Abierto', agent: 'none', client: 'agrovial', waiting: 160, sla: 120, noReply: true },
  { id: 1284, title: 'Error 500 al aprobar vacaciones de más de 14 días', system: 'RRHH', priority: 'Alta', status: 'EnEspera', agent: 'TR', client: 'ribera', waiting: 130, sla: 480 },
  { id: 1281, title: 'Agregar filtro por depósito en el reporte de stock', system: 'STK', priority: 'Media', status: 'EnProgreso', agent: 'LF', client: 'parana', waiting: 300, sla: 1440 },
  { id: 1279, title: 'El portal no envía el mail de recuperación de clave', system: 'PORT', priority: 'Critica', status: 'Abierto', agent: 'TR', client: 'agrovial', waiting: 70, sla: 60 },
  { id: 1275, title: 'Redondeo de centavos en conciliación bancaria', system: 'TES', priority: 'Media', status: 'Resuelto', agent: 'LF', client: 'ribera', waiting: null, sla: 1440, updated: [1, 11, 2] },
  { id: 1270, title: 'Cambiar logo en el encabezado de los remitos', system: 'STK', priority: 'Baja', status: 'Abierto', agent: 'none', client: 'parana', waiting: 4300, sla: 4320 },
  { id: 1266, title: 'Lentitud al abrir legajos con más de 200 adjuntos', system: 'RRHH', priority: 'Alta', status: 'EnProgreso', agent: 'SB', client: 'ribera', waiting: 360, sla: 480 },
  { id: 1261, title: 'Duplica el asiento al anular una orden de pago', system: 'TES', priority: 'Critica', status: 'Resuelto', agent: 'SB', client: 'agrovial', waiting: null, sla: 60, updated: [10, 12, 0] },
  { id: 1255, title: 'El buscador de clientes no encuentra por razón social', system: 'FACT', priority: 'Media', status: 'EnEspera', agent: 'LF', client: 'agrovial', waiting: 1500, sla: 1440 },
];

/** Las fechas se calculan desde `now`, así la lista se ve igual cualquier día. */
export function mockTickets(now = new Date()): TicketListItem[] {
  const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
  const dayAt = (daysAgo: number, hour: number, minute: number) =>
    new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - daysAgo,
      hour,
      minute,
    ).toISOString();

  return ROWS.map((row) => {
    const updatedAt = row.updated ? dayAt(...row.updated) : minutesAgo(row.waiting ?? 0);
    return {
      id: row.id,
      title: row.title,
      status: row.status,
      priority: row.priority,
      systemCode: row.system,
      systemName: SYSTEMS[row.system],
      ...CLIENTS[row.client],
      ...AGENTS[row.agent],
      createdAt: updatedAt,
      updatedAt,
      lastReplyAt: row.noReply ? null : updatedAt,
      waitingMinutes: row.waiting,
      slaMinutes: row.sla,
    };
  });
}
