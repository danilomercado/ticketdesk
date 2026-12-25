import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/http/api-error';
import { stubDialog } from '../../shared/dialog.testing';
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
  const changes = new Subject<void>();
  let saved: Subject<void>;
  const users = {
    changes,
    create: () => {
      return new Subject().pipe();
    },
    update: () => (saved = new Subject<void>()),
    list: (query: UserQuery) => {
      const reply = new Subject<UserListResponse>();
      calls.push({ query, reply });
      return reply;
    },
  };

  beforeAll(stubDialog);

  async function render(url = '/admin/usuarios') {
    calls = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'admin/usuarios', component: UsersComponent }]),
        { provide: UsersService, useValue: users },
        { provide: AuthService, useValue: { user: () => ({ id: 1 }) } },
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
    const go = async (to: string) => {
      await harness.navigateByUrl(to);
      await stable();
    };
    const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
      el.querySelector<T>(selector)!;
    const text = (selector: string) => get(selector)?.textContent?.replace(/\s+/g, ' ').trim();
    const input = () => get<HTMLInputElement>('.search input');
    const type = (value: string) => {
      input().value = value;
      input().dispatchEvent(new Event('input'));
    };
    const tab = (label: string) =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('.seg button')).find(
        (button) => button.textContent!.trim() === label,
      )!;
    const url$ = () => TestBed.inject(Router).url;
    return { el, get, text, answer, go, stable, input, type, tab, last, url: url$ };
  }

  afterEach(() => vi.useRealTimers());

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
    expect(cells[0].slice(1, 5)).toEqual(['Técnico', '—', 'Activo', 'Nunca']);
    expect(cells[1].slice(1, 5)).toEqual([
      'Cliente',
      'Transportes Ribera',
      'Inactivo',
      `05/03/2020 ${new Date('2020-03-05T15:00:00Z').getHours()}:00`,
    ]);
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

  it('escribir rápido hace un solo pedido', async () => {
    const { type, answer, stable, url, input } = await render();
    await answer(response([user(1)]));
    vi.useFakeTimers();

    for (const value of ['l', 'lu', 'lucia ']) {
      type(value);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(300);
    vi.useRealTimers();
    await stable();

    expect(calls.map((call) => call.query)).toEqual([
      { pageSize: 10 },
      { q: 'lucia', pageSize: 10 },
    ]);
    expect(url()).toBe('/admin/usuarios?q=lucia');
    expect(input().value).toBe('lucia ');
  });

  it('una navegación externa descarta la búsqueda pendiente y reescribe el campo', async () => {
    const { type, answer, go, input, url } = await render('/admin/usuarios?q=ana');
    await answer(response([user(1)]));
    vi.useFakeTimers();
    type('anab');

    vi.useRealTimers();
    await go('/admin/usuarios');
    await new Promise((resolve) => setTimeout(resolve, 350));

    expect(input().value).toBe('');
    expect(url()).toBe('/admin/usuarios');
    expect(calls).toHaveLength(2);
  });

  it('filtrar por rol vuelve a la página 1 y lleva lo escrito', async () => {
    const { tab, type, answer, stable, url } = await render('/admin/usuarios?page=2');
    await answer(response([user(1)], { page: 2, total: 24 }));
    expect(tab('Todos').getAttribute('aria-pressed')).toBe('true');
    type('sur');

    tab('Clientes').click();
    await stable();

    expect(url()).toBe('/admin/usuarios?role=Cliente&q=sur');
    expect(calls.at(-1)!.query).toEqual({ role: 'Cliente', q: 'sur', pageSize: 10 });
    expect(tab('Clientes').getAttribute('aria-pressed')).toBe('true');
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

  it('sin resultados ofrece limpiar los filtros', async () => {
    const { get, text, answer, stable, url } = await render('/admin/usuarios?role=Admin&q=zz');
    await answer(response([]));
    expect(text('.empty h3')).toBe('Ningún usuario coincide');

    get<HTMLButtonElement>('.empty .btn').click();
    await stable();

    expect(url()).toBe('/admin/usuarios');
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

  describe('panel', () => {
    async function open() {
      const view = await render();
      document.body.appendChild(view.el);
      await view.answer(response([user(1, { name: 'Ana', role: 'Admin' }), user(2)]));
      const edit = (index: number) =>
        view.el.querySelectorAll<HTMLButtonElement>('tbody td.end button')[index];
      const click = async (element: HTMLElement) => {
        element.focus();
        element.click();
        await view.stable();
      };
      const panelTitle = () => view.el.querySelector('app-user-form h2')?.textContent;
      const create = () => view.get<HTMLButtonElement>('.page-head .btn');
      const close = () => view.get<HTMLButtonElement>('button[aria-label="Cerrar"]');
      const dialogButton = (label: string) =>
        Array.from(view.el.querySelectorAll<HTMLButtonElement>('dialog[open] button')).find(
          (b) => b.textContent!.trim() === label,
        )!;
      const rename = async (value: string) => {
        const input = view.get<HTMLInputElement>('#u-name');
        input.value = value;
        input.dispatchEvent(new Event('input'));
        await view.stable();
      };
      return { ...view, edit, click, panelTitle, create, close, dialogButton, rename };
    }

    afterEach(() => document.body.replaceChildren());

    it('no está hasta que se pide; al abrir toma el foco y al cerrar lo devuelve', async () => {
      const view = await open();
      expect(view.panelTitle()).toBeUndefined();
      expect(view.get('.split').classList).not.toContain('open');

      await view.click(view.edit(1));

      expect(view.panelTitle()).toBe('Editar usuario');
      expect(document.activeElement).toBe(view.get('app-user-form h2'));
      expect(view.el.querySelectorAll('tbody tr[aria-selected="true"]')).toHaveLength(1);
      expect(view.get('tbody tr:nth-child(2)').getAttribute('aria-selected')).toBe('true');

      await view.click(view.close());
      expect(view.panelTitle()).toBeUndefined();
      expect(document.activeElement).toBe(view.edit(1));
    });

    it('si el botón que abrió ya no puede tomar el foco, va al título', async () => {
      const view = await open();
      await view.click(view.edit(1));
      // Como un botón oculto: focus() no hace nada.
      view.edit(1).disabled = true;

      await view.click(view.close());

      expect(document.activeElement).toBe(view.get('h1'));
    });

    it('en celular, el nombre abre la edición', async () => {
      const view = await open();

      await view.click(view.get('.name-button'));

      expect(view.panelTitle()).toBe('Editar usuario');
      expect(view.get<HTMLInputElement>('#u-name').value).toBe('Ana');
    });

    it('solo al propio admin se le bloquea el rol', async () => {
      const view = await open();

      await view.click(view.edit(0));
      expect(view.get<HTMLSelectElement>('#u-role').disabled).toBe(true);

      await view.click(view.edit(1));
      expect(view.get<HTMLSelectElement>('#u-role').disabled).toBe(false);
    });

    it('con cambios sin guardar, cambiar de usuario o cerrar pide confirmación', async () => {
      const view = await open();
      await view.click(view.create());
      await view.rename('Bea');

      await view.click(view.edit(1));
      expect(view.get('dialog[open] h2').textContent).toBe('¿Descartar los cambios?');
      await view.click(view.dialogButton('Seguir editando'));
      expect(view.panelTitle()).toBe('Nuevo usuario');
      expect(view.get<HTMLInputElement>('#u-name').value).toBe('Bea');

      await view.click(view.close());
      await view.click(view.dialogButton('Descartar'));
      expect(view.panelTitle()).toBeUndefined();
      expect(document.activeElement).toBe(view.create());
    });

    it('sin cambios se cambia de usuario sin preguntar', async () => {
      const view = await open();
      await view.click(view.edit(0));

      await view.click(view.edit(1));

      expect(view.el.querySelector('dialog[open]')).toBeNull();
      expect(view.get<HTMLInputElement>('#u-name').value).toBe('Usuario 2');
    });

    it('si la fila guardada sale de la vista, el foco va al título', async () => {
      const view = await open();
      await view.click(view.edit(1));
      await view.click(view.get('app-user-form .btn-primary'));

      // Lo que hace el servicio: primero avisa el cambio y después responde.
      changes.next();
      saved.next();
      await view.stable();
      expect(document.activeElement).toBe(view.edit(1));
      await view.answer(response([user(1, { name: 'Ana', role: 'Admin' })]));

      expect(document.activeElement).toBe(view.get('h1'));
    });

    it('durante un guardado no se cambia de panel ni se cierra', async () => {
      const view = await open();
      await view.click(view.edit(1));
      await view.click(view.get('app-user-form .btn-primary'));

      await view.click(view.edit(0));
      await view.click(view.create());
      await view.click(view.close());

      expect(view.panelTitle()).toBe('Editar usuario');
      expect(view.get<HTMLInputElement>('#u-name').value).toBe('Usuario 2');
      expect(view.el.querySelector('dialog[open]')).toBeNull();
    });

    it('después de un cambio recarga la lista y los totales sin mostrar "cargando"', async () => {
      const view = await open();

      changes.next();
      await view.stable();

      expect(calls).toHaveLength(2);
      expect(view.el.querySelector('[aria-busy="true"]')).toBeNull();
      expect(view.el.querySelectorAll('tbody tr')).toHaveLength(2);
      await view.answer(
        response([user(1), user(2), user(3)], {
          counts: { clientes: 21, tecnicos: 3, admins: 1 },
        }),
      );
      expect(view.el.querySelectorAll('tbody tr')).toHaveLength(3);
      expect(view.text('.page-head p')).toContain('25 usuarios');
    });
  });
});
