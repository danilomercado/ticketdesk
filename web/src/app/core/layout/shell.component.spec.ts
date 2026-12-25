import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { routes } from '../../app.routes';
import { Role, User } from '../auth/auth.model';
import { AuthService } from '../auth/auth.service';
import { ShellComponent } from './shell.component';

const BANDEJA = [
  'Activos del equipo, 11',
  'Asignados a mí, 5',
  'Sin asignar, 3',
  'Vencidos, 3',
  'Esperando al cliente, 2',
  'Resueltos, 2',
];
const SISTEMAS = [
  'Facturación, 3',
  'Legajos, 2',
  'Stock y depósitos, 3',
  'Portal de clientes, 1',
  'Tesorería, 0',
];

const CASES: { role: Role; side: string[]; tabs: string[] }[] = [
  {
    role: 'Cliente',
    side: ['Abiertos, 3', 'Esperan mi respuesta, 1', 'Resueltos, 4'],
    tabs: ['Mis tickets', 'Nuevo'],
  },
  { role: 'Tecnico', side: [...BANDEJA, ...SISTEMAS], tabs: ['Bandeja', 'Nuevo'] },
  {
    role: 'Admin',
    side: [...BANDEJA, ...SISTEMAS, 'Tablero', 'Usuarios'],
    tabs: ['Bandeja', 'Nuevo', 'Tablero', 'Usuarios'],
  },
];

@Component({ template: '' })
class Blank {}

const user = (role: Role): User => ({
  id: 1,
  name: 'Ana María Paz',
  email: 'ana@ticketdesk.test',
  role,
  company: null,
});

describe('ShellComponent', () => {
  const session = signal<User | null>(null);
  let logout: Subject<void>;
  const auth = {
    user: session,
    role: () => session()?.role ?? null,
    logout: vi.fn(() => (logout = new Subject<void>())),
  };

  // El shell se crea a mano: con las rutas reales su outlet montaría un segundo shell adentro.
  beforeEach(() => {
    auth.logout.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        { provide: AuthService, useValue: auth },
      ],
    });
  });

  async function render(role: Role | null = 'Tecnico') {
    session.set(role ? user(role) : null);
    const fixture = TestBed.createComponent(ShellComponent);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const all = (selector: string) => Array.from(el.querySelectorAll<HTMLElement>(selector));
    const get = (selector: string) => el.querySelector<HTMLElement>(selector)!;
    const stable = () => fixture.whenStable();
    const go = async (url: string) => {
      await TestBed.inject(Router).navigateByUrl(url);
      await fixture.whenStable();
    };
    return { el, all, get, go, stable };
  }

  const names = (links: HTMLElement[]) => links.map((a) => a.getAttribute('aria-label'));
  const texts = (links: HTMLElement[]) => links.map((a) => a.textContent?.trim());

  for (const { role, side, tabs } of CASES) {
    it(`${role}: muestra sus links laterales y pestañas, en orden`, async () => {
      const { all } = await render(role);
      expect(names(all('.side .group a'))).toEqual(side);
      expect(texts(all('.tabbar a'))).toEqual(tabs);
    });
  }

  it('arma los destinos con los query params de la API', async () => {
    const { all } = await render('Admin');
    expect(all('.side a').map((a) => a.getAttribute('href'))).toEqual([
      '/tickets/nuevo',
      '/tickets',
      '/tickets?view=mine',
      '/tickets?view=unassigned',
      '/tickets?view=overdue',
      '/tickets?view=waiting',
      '/tickets?view=resolved',
      ...[1, 2, 3, 4, 5].map((id) => `/tickets?systemId=${id}`),
      '/admin/tablero',
      '/admin/usuarios',
    ]);
  });

  it('marca un solo link lateral según la URL', async () => {
    const { all, go } = await render('Admin');
    const current = () => names(all('.side [aria-current="page"]'));

    await go('/tickets');
    expect(current()).toEqual(['Activos del equipo, 11']);
    await go('/tickets?view=overdue');
    expect(current()).toEqual(['Vencidos, 3']);
    await go('/tickets?systemId=3');
    expect(current()).toEqual(['Stock y depósitos, 3']);
    await go('/admin/usuarios');
    expect(current()).toEqual(['Usuarios']);
    await go('/tickets?view=nada');
    expect(current()).toEqual([]);
  });

  it('deja Bandeja activa con cualquier query param y no en otras rutas', async () => {
    const { all, go } = await render();
    const current = () => texts(all('.tabbar [aria-current="page"]'));

    await go('/tickets?view=mine');
    expect(current()).toEqual(['Bandeja']);
    await go('/tickets?systemId=2');
    expect(current()).toEqual(['Bandeja']);
    await go('/tickets/nuevo');
    expect(current()).toEqual(['Nuevo']);
  });

  it('da nombre a las dos navegaciones y a los botones de ícono', async () => {
    const { all } = await render();
    expect(names(all('nav'))).toEqual(['Navegación', 'Navegación móvil']);
    expect(names(all('.side .new, .me > button'))).toEqual(['Nuevo ticket', 'Salir']);
  });

  it('"Ir al contenido" mueve el foco a main sin cambiar la URL', async () => {
    const { el, go } = await render();
    await go('/tickets?view=mine');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });

    el.querySelector('.skip')!.dispatchEvent(click);

    expect(click.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(el.querySelector('main'));
    expect(TestBed.inject(Router).url).toBe('/tickets?view=mine');
  });

  for (const [role, label] of [
    ['Cliente', 'Cliente'],
    ['Tecnico', 'Técnico'],
    ['Admin', 'Admin'],
  ] as const) {
    it(`${role}: nombre, iniciales y rol salen de la sesión`, async () => {
      const { get, all } = await render(role);
      expect(get('.me > .av').textContent).toBe('AP');
      expect(get('.me > div').textContent).toContain('Ana María Paz');
      expect(get('.me > div small').textContent).toBe(label);
      expect(all('.trigger').map((b) => b.getAttribute('aria-label'))).toEqual([
        'Cuenta de Ana María Paz',
        'Cuenta de Ana María Paz',
      ]);
    });
  }

  it('el menú del celular lleva las mismas vistas que la barra lateral; el de al lado, no', async () => {
    const { all } = await render('Admin');
    expect(names(all('.topbar .panel .group a'))).toEqual(names(all('.side > .group a')));
    expect(all('.me .panel a')).toEqual([]);
  });

  it('sin sesión no muestra vistas ni cuenta', async () => {
    const { all } = await render(null);
    expect(all('.group, .me, app-account-menu, .tabbar')).toEqual([]);
    expect(all('.side .new')).toHaveLength(1);
  });

  for (const selector of ['.me > button', '.me .panel .btn', '.topbar .panel .btn']) {
    it(`"Salir" (${selector}) cierra la sesión y navega a /login`, async () => {
      const { get, stable } = await render();
      const button = get(selector) as HTMLButtonElement;

      button.click();
      await stable();
      expect(button.disabled).toBe(true);
      expect(TestBed.inject(Router).url).not.toBe('/login');

      logout.next();
      logout.complete();
      await stable();
      expect(auth.logout).toHaveBeenCalledTimes(1);
      expect(TestBed.inject(Router).url).toBe('/login');
    });
  }

  it('si "Salir" falla avisa, no navega y deja reintentar', async () => {
    const { get, go, stable } = await render();
    await go('/tickets');
    get('.me > button').click();
    logout.error(new Error('caída'));
    await stable();

    const alert = get('[role="alert"]');
    expect(alert.textContent).toContain('No se pudo cerrar la sesión.');
    expect((get('.me > button') as HTMLButtonElement).disabled).toBe(false);
    expect(TestBed.inject(Router).url).toBe('/tickets');

    alert.querySelector('button')!.click();
    await stable();
    logout.next();
    await stable();
    expect(auth.logout).toHaveBeenCalledTimes(2);
    expect(TestBed.inject(Router).url).toBe('/login');
  });

  async function failLogout() {
    const view = await render();
    await view.go('/tickets');
    // En el documento, para poder comprobar el foco.
    document.body.appendChild(view.el);
    view.get('.me > button').click();
    logout.error(new Error('caída'));
    await view.stable();
    return { ...view, retry: () => view.get('[role="alert"] button') as HTMLButtonElement };
  }

  it('al fallar enfoca "Reintentar", que conserva el aviso y el foco mientras reintenta', async () => {
    const { el, get, retry, stable } = await failLogout();
    const alert = get('[role="alert"]');
    const message = alert.querySelector('span');
    const button = retry();
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-disabled')).toBe('false');

    button.click();
    await stable();
    expect(get('[role="alert"]')).toBe(alert);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);

    // aria-disabled no frena el clic: lo frena la guarda.
    button.click();
    expect(auth.logout).toHaveBeenCalledTimes(2);

    button.blur();
    logout.error(new Error('caída'));
    await stable();
    expect(get('[role="alert"]')).toBe(alert);
    expect(alert.querySelector('span')).not.toBe(message);
    expect(button.getAttribute('aria-disabled')).toBe('false');
    expect(document.activeElement).toBe(button);
    el.remove();
  });

  it('oculta el aviso al navegar a otra pantalla', async () => {
    const { el, all, go } = await failLogout();
    await go('/tickets?view=mine');
    expect(all('[role="alert"]')).toEqual([]);
    el.remove();
  });

  it('cualquier URL muestra un único shell mientras no existan las pantallas', async () => {
    TestBed.resetTestingModule().configureTestingModule({
      providers: [provideRouter(routes), { provide: AuthService, useValue: auth }],
    });
    const harness = await RouterTestingHarness.create('/ruta/que/no/existe');
    await harness.fixture.whenStable();
    const el = harness.fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.side')).toHaveLength(1);
  });
});
