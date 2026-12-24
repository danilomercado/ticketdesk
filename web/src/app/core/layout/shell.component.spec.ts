import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { Role, ShellComponent } from './shell.component';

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

describe('ShellComponent', () => {
  // El shell se crea a mano: con las rutas reales su outlet montaría un segundo shell adentro.
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: '**', component: Blank }])],
    });
  });

  async function render(role: Role = 'Tecnico') {
    const fixture = TestBed.createComponent(ShellComponent);
    fixture.componentRef.setInput('user', { name: 'Ana', initials: 'AN', role, roleLabel: role });
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const all = (selector: string) => Array.from(el.querySelectorAll<HTMLElement>(selector));
    const go = async (url: string) => {
      await TestBed.inject(Router).navigateByUrl(url);
      await fixture.whenStable();
    };
    return { el, all, go };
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
      '/login',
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
    expect(names(all('.side .new, .me a'))).toEqual(['Nuevo ticket', 'Salir']);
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

  it('cualquier URL muestra un único shell mientras no existan las pantallas', async () => {
    TestBed.resetTestingModule().configureTestingModule({ providers: [provideRouter(routes)] });
    const harness = await RouterTestingHarness.create('/ruta/que/no/existe');
    await harness.fixture.whenStable();
    const el = harness.fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.side')).toHaveLength(1);
  });
});
