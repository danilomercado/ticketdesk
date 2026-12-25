import type { ParamMap, Params } from '@angular/router';
import type { Role } from '../core/auth/auth.model';
import { TICKET_PRIORITY, TICKET_STATUS, TicketPriority, TicketStatus } from './ticket-meta';

const ACTIVE_STATUSES = (Object.keys(TICKET_STATUS) as TicketStatus[]).filter(
  (status) => TICKET_STATUS[status].active,
);

/** Parámetros de GET /api/tickets (TicketQuery en TicketDtos.cs). */
export interface TicketListQuery {
  view?: 'mine' | 'unassigned' | 'overdue' | 'waiting' | 'resolved';
  status?: TicketStatus[];
  priority?: TicketPriority;
  systemId?: number;
  q?: string;
  sort?: 'urgency' | 'newest';
  page?: number;
  pageSize?: number;
}

export type StatusChoice = TicketStatus | 'activos' | 'todos';

// "activos" es el valor por defecto: no se escribe en la URL.
const OPEN_STATUSES: StatusChoice[] = ['activos', ...ACTIVE_STATUSES];
const ANY_STATUS: StatusChoice[] = [
  'activos',
  'todos',
  ...(Object.keys(TICKET_STATUS) as TicketStatus[]),
];

export type TicketViewKey = 'active' | NonNullable<TicketListQuery['view']>;

interface TicketView {
  label: string;
  /** Solo las vistas que ve un Cliente. */
  clientLabel?: string;
  /** Estados que se pueden elegir sin salir de la vista. El primero es el que muestra sola. */
  statuses: StatusChoice[];
  query: TicketListQuery;
}

/** Las vistas de la bandeja: textos de la barra lateral y del listado, y su pedido a la API. */
export const TICKET_VIEWS: Record<TicketViewKey, TicketView> = {
  active: {
    label: 'Activos del equipo',
    clientLabel: 'Abiertos',
    statuses: ANY_STATUS,
    query: { status: ACTIVE_STATUSES },
  },
  mine: {
    label: 'Asignados a mí',
    statuses: ANY_STATUS,
    query: { view: 'mine', status: ACTIVE_STATUSES },
  },
  unassigned: {
    label: 'Sin asignar',
    statuses: OPEN_STATUSES,
    query: { view: 'unassigned' },
  },
  overdue: {
    label: 'Vencidos',
    statuses: OPEN_STATUSES,
    query: { view: 'overdue' },
  },
  waiting: {
    label: 'Esperando al cliente',
    clientLabel: 'Esperan mi respuesta',
    statuses: ['EnEspera'],
    query: { view: 'waiting' },
  },
  resolved: {
    label: 'Resueltos',
    clientLabel: 'Resueltos',
    statuses: ['Resuelto'],
    query: { view: 'resolved' },
  },
};

/**
 * La vista y el estado que quedan al elegir un estado. Si la vista actual no lo admite, se sale de
 * ella.
 */
export function withStatus(
  current: TicketViewKey,
  status: StatusChoice,
): Pick<TicketFilter, 'view' | 'status'> {
  const view = TICKET_VIEWS[current].statuses.includes(status) ? current : 'active';
  const isDefault = status === TICKET_VIEWS[view].statuses[0];
  return { view, status: isDefault ? undefined : (status as TicketFilter['status']) };
}

/** Cómo se llama el listado para cada rol, y el botón que vuelve a él. */
export const inboxTexts = (role: Role | null) =>
  role === 'Cliente'
    ? { name: 'Mis tickets', back: 'Volver a mis tickets' }
    : { name: 'Bandeja', back: 'Volver a la bandeja' };

/** Id válido en una URL: entero positivo que entra en un int. */
export const isId = (value: string | null | undefined) => /^[1-9]\d{0,8}$/.test(value ?? '');

/** Lo que dice la URL de la bandeja. Cada campo ausente es su valor por defecto. */
export interface TicketFilter {
  view: TicketViewKey;
  status?: TicketStatus | 'todos';
  priority?: TicketPriority;
  systemId?: number;
  q?: string;
  sort?: 'newest';
  page?: number;
  /** El ticket elegido en la bandeja. No es un filtro: no viaja a la API. */
  sel?: number;
}

// TicketQuery.MaxPage en TicketDtos.cs: más que eso la API responde 400.
const MAX_PAGE = 42_949_672;

/** Lee la URL. Lo inválido (o una vista que el rol no tiene) se trata como ausente. */
export function parseTicketFilter(params: Pick<ParamMap, 'get'>, isClient: boolean): TicketFilter {
  const filter: TicketFilter = { view: 'active' };
  const view = params.get('view');
  if (view && Object.hasOwn(TICKET_VIEWS, view)) {
    const key = view as TicketViewKey;
    if (!isClient || key === 'active' || TICKET_VIEWS[key].clientLabel) filter.view = key;
  }
  const status = params.get('status') as StatusChoice;
  // El primero es el valor por defecto: escrito o no, es lo mismo.
  if (TICKET_VIEWS[filter.view].statuses.indexOf(status) > 0) {
    filter.status = status as TicketFilter['status'];
  }
  const priority = params.get('priority');
  if (priority && Object.hasOwn(TICKET_PRIORITY, priority)) {
    filter.priority = priority as TicketPriority;
  }
  const systemId = params.get('systemId');
  if (isId(systemId)) filter.systemId = Number(systemId);
  const q = params.get('q')?.trim();
  if (q && q.length <= 100) filter.q = q;
  if (params.get('sort') === 'newest') filter.sort = 'newest';
  const page = params.get('page');
  if (isId(page) && Number(page) > 1 && Number(page) <= MAX_PAGE) filter.page = Number(page);
  const sel = params.get('sel');
  if (isId(sel)) filter.sel = Number(sel);
  return filter;
}

/** El título del listado. `systemName` solo se usa si el filtro es por sistema. */
export function listTitle(
  filter: TicketFilter,
  isClient: boolean,
  systemName: string | null,
): string {
  const view = TICKET_VIEWS[filter.view];
  const label = (isClient && view.clientLabel) || view.label;
  if (filter.view !== 'active') return label;
  // Sin vista manda el sistema; con otro estado elegido, la lista ya no es la de los activos.
  if (filter.systemId !== undefined && systemName) return systemName;
  const other = isClient ? 'Mis tickets' : 'Tickets';
  return filter.status === undefined ? label : other;
}

/** La vuelta de parseTicketFilter: el router no escribe los campos ausentes. */
export function toUrlParams({ view, ...rest }: TicketFilter): Params {
  return { view: view === 'active' ? undefined : view, ...rest };
}

export function toListQuery(filter: TicketFilter): TicketListQuery {
  const { view, status, priority, systemId, q, sort, page } = filter;
  const query: TicketListQuery = { ...TICKET_VIEWS[view].query, pageSize: 25 };
  if (status === 'todos') delete query.status;
  else if (status) query.status = [status];
  if (priority) query.priority = priority;
  if (systemId !== undefined) query.systemId = systemId;
  if (q) query.q = q;
  if (sort) query.sort = sort;
  if (page) query.page = page;
  return query;
}
