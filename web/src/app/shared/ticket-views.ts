import type { Role } from '../core/auth/auth.model';
import { TICKET_STATUS, TicketStatus } from './ticket-meta';

const ACTIVE_STATUSES = (Object.keys(TICKET_STATUS) as TicketStatus[]).filter(
  (status) => TICKET_STATUS[status].active,
);

/** Parámetros de GET /api/tickets (TicketQuery en TicketDtos.cs). */
export interface TicketListQuery {
  view?: 'mine' | 'unassigned' | 'overdue' | 'waiting' | 'resolved';
  status?: TicketStatus[];
  systemId?: number;
  q?: string;
  sort?: 'urgency' | 'newest';
  page?: number;
  pageSize?: number;
}

export type TicketViewKey = 'active' | NonNullable<TicketListQuery['view']>;

interface TicketView {
  label: string;
  /** Solo las vistas que ve un Cliente. */
  clientLabel?: string;
  /** Lo que muestra el chip "Estado". */
  chip: string;
  query: TicketListQuery;
}

/** Las vistas de la bandeja: textos de la barra lateral y del listado, y su pedido a la API. */
export const TICKET_VIEWS: Record<TicketViewKey, TicketView> = {
  active: {
    label: 'Activos del equipo',
    clientLabel: 'Abiertos',
    chip: 'activos',
    query: { status: ACTIVE_STATUSES },
  },
  mine: {
    label: 'Asignados a mí',
    chip: 'activos',
    query: { view: 'mine', status: ACTIVE_STATUSES },
  },
  unassigned: { label: 'Sin asignar', chip: 'activos', query: { view: 'unassigned' } },
  overdue: { label: 'Vencidos', chip: 'activos', query: { view: 'overdue' } },
  waiting: {
    label: 'Esperando al cliente',
    clientLabel: 'Esperan mi respuesta',
    chip: 'en espera',
    query: { view: 'waiting' },
  },
  resolved: {
    label: 'Resueltos',
    clientLabel: 'Resueltos',
    chip: 'resueltos',
    query: { view: 'resolved' },
  },
};

/** Cómo se llama el listado para cada rol, y el botón que vuelve a él. */
export const inboxTexts = (role: Role | null) =>
  role === 'Cliente'
    ? { name: 'Mis tickets', back: 'Volver a mis tickets' }
    : { name: 'Bandeja', back: 'Volver a la bandeja' };

/** Id válido en una URL: entero positivo que entra en un int. */
export const isId = (value: string | null | undefined) => /^[1-9]\d{0,8}$/.test(value ?? '');

export interface TicketFilter {
  view: TicketViewKey;
  systemId?: number;
}

/**
 * Lee la URL. Lo inválido (o una vista que el rol no tiene) se trata como ausente. Los links nunca
 * combinan vista y sistema: si llegan juntos, manda la vista.
 */
export function parseTicketFilter(
  view: string | null,
  systemId: string | null,
  isClient: boolean,
): TicketFilter {
  if (view && Object.hasOwn(TICKET_VIEWS, view)) {
    const key = view as TicketViewKey;
    if (key !== 'active' && (!isClient || TICKET_VIEWS[key].clientLabel)) return { view: key };
  }
  return isId(systemId) ? { view: 'active', systemId: Number(systemId) } : { view: 'active' };
}

export function toListQuery({ view, systemId }: TicketFilter): TicketListQuery {
  const query = { ...TICKET_VIEWS[view].query, pageSize: 25 };
  return systemId === undefined ? query : { ...query, systemId };
}
