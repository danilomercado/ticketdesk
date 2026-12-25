import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { ApiError } from '../../core/http/api-error';
import { UsersComponent } from './users.component';
import { UserItem, UserListResponse, UserQuery, UsersService } from './users.service';

const user = (id: number, patch: Partial<UserItem> = {}): UserItem => ({
  id,
  name: `Usuario ${id}`,
  email: `u${id}@ticketdesk.test`,
  role: 'Tecnico',
  company: null,
  isActive: true,
  lastLoginAt: null,
  ...patch,
});

const response = (items: UserItem[], patch: Partial<UserListResponse> = {}): UserListResponse => ({
  items,
  page: 1,
  pageSize: 10,
  total: items.length,
  counts: { clientes: 20, tecnicos: 3, admins: 1 },
  ...patch,
});

describe('UsersComponent', () => {
  let calls: { query: UserQuery; reply: Subject<UserListResponse> }[];
  const users = {
    list: (query: UserQuery) => {
      const reply = new Subject<UserListResponse>();
      calls.push({ query, reply });
      return reply;
    },
  };

  async function render(url = '/admin/usuarios') {
    calls = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'admin/usuarios', component: UsersComponent }]),
        { provide: UsersService, useValue: users },
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    const el = harness.routeNativeElement!;
    const stable = () => harness.fixture.whenStable();
    const last = () => calls[calls.length - 1];
    const answer = async (data: UserListResponse) => {
      last().reply.next(data);
      await stable();
    };
    const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
      el.querySelector<T>(selector)!;
    const text = (selector: string) => get(selector)?.textContent?.replace(/\s+/g, ' ').trim();
    const url$ = () => TestBed.inject(Router).url;
    return { el, get, text, answer, stable, last, url: url$ };
  }

  it('muestra carga y después la tabla, con rol, empresa, estado y último ingreso', async () => {
    const { el, get, text, answer } = await render();
    expect(get('[aria-busy="true"] .sr-only').textContent).toBe('Cargando usuarios');
    expect(calls[0].query).toEqual({ pageSize: 10 });

    await answer(
      response([
        user(1, { name: 'Lucía Ferreyra' }),
        user(2, {
          role: 'Cliente',
          company: 'Transportes Ribera',
          isActive: false,
          lastLoginAt: '2020-03-05T15:00:00Z',
        }),
      ]),
    );

    const cells = Array.from(el.querySelectorAll('tbody tr'), (row) =>
      Array.from(row.querySelectorAll('td'), (cell) => cell.textContent!.trim()),
    );
    expect(cells[0].slice(1)).toEqual(['Técnico', '—', 'Activo', 'Nunca']);
    expect(cells[1].slice(1)).toEqual(['Cliente', 'Transportes Ribera', 'Inactivo', '5 mar 2020']);
    expect(text('.who .av')).toBe('LF');
    expect(text('.table-foot .num')).toBe('1–2 de 2');
    expect(text('.page-head p')).toBe('24 usuarios: 20 clientes, 3 técnicos y 1 admin.');
  });

  it('el subtítulo usa singular', async () => {
    const { text, answer } = await render();

    await answer(response([user(1)], { counts: { clientes: 1, tecnicos: 0, admins: 0 } }));

    expect(text('.page-head p')).toBe('1 usuario: 1 cliente, 0 técnicos y 0 admins.');
  });

  it('pide lo que dice la URL e ignora lo inválido', async () => {
    await render('/admin/usuarios?role=Cliente&q=rib&page=3');
    expect(calls[0].query).toEqual({ role: 'Cliente', q: 'rib', page: 3, pageSize: 10 });

    TestBed.resetTestingModule();
    await render('/admin/usuarios?role=Jefe&page=-1&q=%20');
    expect(calls[0].query).toEqual({ pageSize: 10 });
  });

  it('el paginador escribe la página en la URL', async () => {
    const { get, answer, stable, url } = await render('/admin/usuarios?role=Cliente');
    await answer(response([user(1)], { total: 24 }));

    get<HTMLButtonElement>('button[aria-label="Página 3"]').click();
    await stable();

    expect(url()).toBe('/admin/usuarios?role=Cliente&page=3');
  });

  it('una página fuera de rango va a la última', async () => {
    const { answer, url } = await render('/admin/usuarios?page=9');

    await answer(response([], { page: 9, total: 24 }));

    expect(url()).toBe('/admin/usuarios?page=3');
    expect(calls.at(-1)!.query).toEqual({ page: 3, pageSize: 10 });
  });

  it('un error se puede reintentar', async () => {
    const { get, text, answer, stable, last } = await render();
    last().reply.error(new ApiError(500, 'Falló el servidor.'));
    await stable();
    expect(text('[role="alert"]')).toContain('Falló el servidor.');

    get<HTMLButtonElement>('.alert .btn').click();
    await stable();

    expect(calls).toHaveLength(2);
    await answer(response([user(1)]));
    expect(get('tbody tr')).not.toBeNull();
  });
});
