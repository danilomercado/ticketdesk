import { TICKET_PRIORITY, TICKET_STATUS } from './ticket-meta';

describe('ticket-meta', () => {
  it('usa los mismos plazos por prioridad que la API', () => {
    expect(Object.values(TICKET_PRIORITY).map((p) => p.slaMinutes)).toEqual([4320, 1440, 120, 60]);
  });

  it('marca activos solo Abierto, En progreso y En espera', () => {
    const active = Object.entries(TICKET_STATUS)
      .filter(([, meta]) => meta.active)
      .map(([status]) => status);
    expect(active).toEqual(['Abierto', 'EnProgreso', 'EnEspera']);
  });
});
