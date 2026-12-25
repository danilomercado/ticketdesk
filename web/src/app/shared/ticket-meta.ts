import type { Role } from '../core/auth/auth.model';

// Nombres exactos que manda la API (api/TicketDesk.Api/Entities).
export type TicketStatus = 'Abierto' | 'EnProgreso' | 'EnEspera' | 'Resuelto' | 'Cerrado';
export type TicketPriority = 'Baja' | 'Media' | 'Alta' | 'Critica';

export const TICKET_STATUS: Record<
  TicketStatus,
  { label: string; color: string; active: boolean }
> = {
  Abierto: { label: 'Abierto', color: 'var(--st-abierto)', active: true },
  EnProgreso: { label: 'En progreso', color: 'var(--st-progreso)', active: true },
  EnEspera: { label: 'En espera', color: 'var(--st-espera)', active: true },
  Resuelto: { label: 'Resuelto', color: 'var(--st-resuelto)', active: false },
  Cerrado: { label: 'Cerrado', color: 'var(--st-cerrado)', active: false },
};

// Espejo de Transitions y de la regla del Cliente en ChangeStatusAsync (TicketService.cs).
const TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  Abierto: ['EnProgreso', 'EnEspera', 'Resuelto'],
  EnProgreso: ['EnEspera', 'Resuelto'],
  EnEspera: ['EnProgreso', 'Resuelto'],
  Resuelto: ['Cerrado', 'Abierto'],
  Cerrado: [],
};

/** A qué estados puede pasar el ticket quien mira. Un Cliente solo cierra o reabre lo resuelto. */
export function nextStatuses(status: TicketStatus, role: Role | null): TicketStatus[] {
  if (!role || (role === 'Cliente' && status !== 'Resuelto')) return [];
  return TRANSITIONS[status];
}

// Plazos en minutos: espejo de las constantes de TicketService.cs.
export const TICKET_PRIORITY: Record<TicketPriority, { label: string; slaMinutes: number }> = {
  Baja: { label: 'Baja', slaMinutes: 4320 },
  Media: { label: 'Media', slaMinutes: 1440 },
  Alta: { label: 'Alta', slaMinutes: 120 },
  Critica: { label: 'Crítica', slaMinutes: 60 },
};
