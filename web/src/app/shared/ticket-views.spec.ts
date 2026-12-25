import { convertToParamMap, Params } from '@angular/router';
import {
  listTitle,
  parseTicketFilter,
  TicketFilter,
  toListQuery,
  toUrlParams,
} from './ticket-views';

const parse = (params: Params, isClient = false) =>
  parseTicketFilter(convertToParamMap(params), isClient);

describe('filtro de la bandeja en la URL', () => {
  it('lee todos los parámetros y los vuelve a escribir igual', () => {
    const filter: TicketFilter = {
      view: 'mine',
      status: 'EnEspera',
      priority: 'Critica',
      systemId: 3,
      q: `a&b#c%"d'`,
      sort: 'newest',
      page: 4,
      sel: 12,
    };
    expect(parse(toUrlParams(filter))).toEqual(filter);
  });

  it('los valores por defecto no se escriben', () => {
    const params = { status: 'activos', sort: 'urgency', page: '1', q: '   ' };
    expect(parse(params)).toEqual({ view: 'active' });
    expect(Object.values(toUrlParams({ view: 'active' })).filter(Boolean)).toEqual([]);
  });

  it('lo inválido se trata como ausente', () => {
    const params = {
      view: 'toString',
      status: 'constructor',
      priority: 'alta',
      systemId: '-1',
      q: 'x'.repeat(101),
      sort: 'nada',
      page: '42949673',
    };
    expect(parse(params)).toEqual({ view: 'active' });
    for (const page of ['0', '-2', '1.5', 'x']) expect(parse({ page })).toEqual({ view: 'active' });
    expect(parse({ page: '42949672' }).page).toBe(42949672);
    expect(parse({ q: `  ${'x'.repeat(100)}  ` }).q).toHaveLength(100);
  });

  it('ignora un id que no entra en un int y nombres heredados de Object', () => {
    expect(parse({ systemId: '2147483648' })).toEqual({ view: 'active' });
    expect(parse({ priority: 'toString' })).toEqual({ view: 'active' });
  });

  for (const [view, admitted, rejected] of [
    ['active', ['todos', 'Abierto', 'Resuelto', 'Cerrado'], []],
    ['mine', ['todos', 'Resuelto', 'Cerrado'], []],
    ['unassigned', ['Abierto', 'EnProgreso', 'EnEspera'], ['todos', 'Resuelto', 'Cerrado']],
    ['overdue', ['Abierto', 'EnProgreso', 'EnEspera'], ['todos', 'Resuelto', 'Cerrado']],
    ['waiting', [], ['todos', 'Abierto', 'EnEspera']],
    ['resolved', [], ['todos', 'Resuelto', 'Cerrado']],
  ] as const) {
    it(`${view}: lee solo los estados que admite`, () => {
      for (const status of admitted) expect(parse({ view, status }).status).toBe(status);
      for (const status of rejected) expect(parse({ view, status }).status).toBeUndefined();
    });
  }

  it('el elegido de la bandeja se lee si es un id, y no viaja a la API', () => {
    expect(parse({ sel: '12' }).sel).toBe(12);
    for (const sel of ['0', '-1', 'x', '2147483648']) {
      expect(parse({ sel })).toEqual({ view: 'active' });
    }
    expect(toListQuery({ view: 'active', sel: 12 })).toEqual(toListQuery({ view: 'active' }));
  });

  it('el título es el mismo para el listado y las migas', () => {
    expect(listTitle({ view: 'active' }, false, null)).toBe('Activos del equipo');
    expect(listTitle({ view: 'active' }, true, null)).toBe('Abiertos');
    expect(listTitle({ view: 'active', status: 'todos' }, false, null)).toBe('Tickets');
    expect(listTitle({ view: 'active', status: 'Cerrado' }, true, null)).toBe('Mis tickets');
    expect(listTitle({ view: 'active', systemId: 1, status: 'todos' }, false, 'Legajos')).toBe(
      'Legajos',
    );
    // Sin filtro de sistema, el nombre no se usa.
    expect(listTitle({ view: 'active' }, false, 'Legajos')).toBe('Activos del equipo');
    expect(listTitle({ view: 'waiting', systemId: 1 }, true, 'Legajos')).toBe(
      'Esperan mi respuesta',
    );
  });

  it('el Cliente no tiene las vistas del equipo, con los mismos filtros', () => {
    expect(parse({ view: 'mine', priority: 'Baja' }, true)).toEqual({
      view: 'active',
      priority: 'Baja',
    });
    expect(parse({ view: 'resolved' }, true)).toEqual({ view: 'resolved' });
  });

  it('"todos" pide sin estado y el resto viaja como parámetro', () => {
    expect(toListQuery({ view: 'mine', status: 'todos', page: 2 })).toEqual({
      view: 'mine',
      pageSize: 25,
      page: 2,
    });
    expect(toListQuery({ view: 'active', status: 'Resuelto', priority: 'Alta' })).toEqual({
      status: ['Resuelto'],
      priority: 'Alta',
      pageSize: 25,
    });
  });
});
