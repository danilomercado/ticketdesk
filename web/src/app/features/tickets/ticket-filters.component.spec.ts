import { Location } from '@angular/common';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, of, ReplaySubject, Subject } from 'rxjs';
import { Role } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { TicketListQuery } from '../../shared/ticket-views';
import { TicketListComponent } from './ticket-list.component';
import { TicketListResponse } from './ticket.model';
import { TicketsService } from './tickets.service';

@Component({ template: '' })
class Blank {}

// La cabecera se prueba con el listado: lo que importa es el recorrido hasta la URL y el pedido.
describe('TicketFiltersComponent', () => {
  const role = signal<Role>('Tecnico');
  let calls: { query: TicketListQuery; reply: Subject<TicketListResponse> }[];
  const tickets = {
    changes: NEVER,
    list: (query: TicketListQuery) => {
      const reply = new Subject<TicketListResponse>();
      calls.push({ query, reply });
      return reply;
    },
    systems: () =>
      of([
        { id: 1, code: 'FACT', name: 'Facturación' },
        { id: 2, code: 'RRHH', name: 'Legajos' },
      ]),
  };

  beforeEach(() => {
    calls = [];
    role.set('Tecnico');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'tickets', component: TicketListComponent },
          { path: 'tickets/:id', component: Blank },
        ]),
        { provide: TicketsService, useValue: tickets },
        { provide: AuthService, useValue: { role } },
      ],
    });
  });
  afterEach(() => vi.useRealTimers());

  async function render(url = '/tickets') {
    const harness = await RouterTestingHarness.create(url);
    const router = TestBed.inject(Router);
    router.setUpLocationChangeListener();
    const el = harness.routeNativeElement!;
    const stable = () => harness.fixture.whenStable();
    await stable();
    // Solo lo que usa debounceTime: Angular sigue programando con setTimeout.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const input = el.querySelector('input')!;
    const type = (text: string) => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
    };
    const wait = async (ms: number) => {
      vi.advanceTimersByTime(ms);
      await stable();
    };
    const go = async (to: string) => {
      await router.navigateByUrl(to);
      await stable();
    };
    const history = async (step: 'back' | 'forward', expected: string) => {
      TestBed.inject(Location)[step]();
      await vi.waitFor(() => expect(router.url).toBe(expected));
      await stable();
    };
    const select = (name: string) =>
      el.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)!;
    const choose = async (name: string, value: string) => {
      select(name).value = value;
      select(name).dispatchEvent(new Event('change'));
      await stable();
    };
    const remove = (name: string) =>
      el.querySelector<HTMLButtonElement>(`[aria-label="Quitar filtro de ${name}"]`);
    const chips = () => Array.from(el.querySelectorAll('.chip b'), (n) => n.textContent);
    const last = () => calls[calls.length - 1].query;
    return {
      el,
      router,
      input,
      type,
      wait,
      go,
      history,
      select,
      choose,
      remove,
      chips,
      last,
      stable,
    };
  }

  it('escribir rápido hace un solo pedido, recortado y sin sumar al historial', async () => {
    const { router, type, wait, last } = await render('/tickets?view=mine&page=3');
    const navigate = vi.spyOn(router, 'navigate');
    for (const text of ['f', 'fa', '  fac  ']) {
      type(text);
      await wait(200);
    }
    await wait(99);
    expect(calls).toHaveLength(1);

    await wait(1);
    expect(calls).toHaveLength(2);
    expect(last().q).toBe('fac');
    // Buscar vuelve a la página 1.
    expect(router.url).toBe('/tickets?view=mine&q=fac');
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.mock.lastCall?.[1]?.replaceUrl).toBe(true);
  });

  it('busca como mucho 100 caracteres', async () => {
    const { input, type, wait, last } = await render();
    expect(input.maxLength).toBe(100);
    type('x'.repeat(130));
    await wait(300);
    expect(last().q).toHaveLength(100);
  });

  it('&, #, % y comillas llegan enteros a la URL y al pedido', async () => {
    const q = `a&b=1#c%20+"d" 'e'`;
    const { router, input, type, wait, last } = await render();
    type(q);
    await wait(300);
    expect(last().q).toBe(q);
    expect(router.parseUrl(router.url).queryParamMap.get('q')).toBe(q);
    expect(input.value).toBe(q);
  });

  it('borrar lo escrito antes de los 300 ms no pide nada ni cambia de página', async () => {
    const { router, type, wait } = await render('/tickets?page=2');
    type('a');
    await wait(100);
    type('');
    await wait(500);
    expect(router.url).toBe('/tickets?page=2');
    expect(calls).toHaveLength(1);
  });

  it('la vuelta de la URL no pisa lo que se sigue escribiendo', async () => {
    const { router, input, type, wait, stable } = await render();
    type('fac ');
    vi.advanceTimersByTime(300);
    // La navegación todavía no terminó.
    type('fac tura');
    await stable();
    expect(input.value).toBe('fac tura');
    await wait(300);
    expect(router.url).toBe('/tickets?q=fac%20tura');
  });

  it('conserva el espacio final, que la URL no lleva', async () => {
    const { input, type, wait } = await render();
    type('error ');
    await wait(300);
    expect(input.value).toBe('error ');
  });

  it('F5 o un link compartido completan el campo y los chips', async () => {
    const { input, chips, select } = await render(
      '/tickets?status=todos&priority=Alta&systemId=2&q=cuit&sort=newest',
    );
    expect(input.value).toBe('cuit');
    expect(chips()).toEqual(['todos', 'alta', 'Legajos']);
    expect(select('Estado').value).toBe('todos');
    expect(select('Prioridad').value).toBe('Alta');
    expect(select('Sistema').value).toBe('2');
    expect(select('Orden').value).toBe('newest');
  });

  it('atrás y adelante actualizan el campo y los chips sin volver a buscar', async () => {
    const { router, input, chips, go, history, type, wait } = await render('/tickets?q=uno');
    await go('/tickets?q=dos&priority=Baja');
    const navigate = vi.spyOn(router, 'navigate');

    await history('back', '/tickets?q=uno');
    expect(input.value).toBe('uno');
    expect(chips()[1]).toBe('todas');
    await history('forward', '/tickets?q=dos&priority=Baja');
    expect(input.value).toBe('dos');
    expect(chips()[1]).toBe('baja');
    await wait(500);
    expect(navigate).not.toHaveBeenCalled();

    // Lo que se escribió antes del cambio no bloquea volver a buscarlo.
    type('tres');
    await wait(300);
    await history('back', '/tickets?q=uno');
    type('tres');
    await wait(300);
    expect(router.url).toBe('/tickets?q=tres');
  });

  for (const to of ['/tickets?view=mine', '/tickets?systemId=1', '/tickets/7']) {
    it(`una búsqueda pendiente no se aplica al ir a ${to}`, async () => {
      const { router, type, go, wait } = await render();
      type('cuit');
      await wait(100);
      await go(to);
      await wait(500);
      expect(router.url).toBe(to);
    });
  }

  for (const [name, move] of [
    ['paginar', '/tickets?q=a&page=3'],
    ['volver a la página 1', '/tickets?q=a'],
  ]) {
    it(`${name} no pisa lo que se escribe y la búsqueda sale después, en la página 1`, async () => {
      const { router, input, type, go, wait, last } = await render('/tickets?q=a&page=2');
      type('a cuit ');
      await wait(100);
      await go(move);
      expect(input.value).toBe('a cuit ');
      await wait(300);
      expect(router.url).toBe('/tickets?q=a%20cuit');
      expect(last()).toEqual(expect.objectContaining({ q: 'a cuit' }));
      expect(last().page).toBeUndefined();
    });
  }

  it('la corrección de una página que no existe no pisa lo que se escribe', async () => {
    const { router, input, type, wait, stable } = await render('/tickets?page=9');
    type('cuit');
    calls[0].reply.next({ items: [], page: 9, pageSize: 25, total: 30 });
    await stable();
    expect(router.url).toBe('/tickets?page=2');
    expect(input.value).toBe('cuit');
    await wait(300);
    expect(router.url).toBe('/tickets?q=cuit');
  });

  it('no busca si hay una navegación a otra pantalla en curso', async () => {
    const { router, type, stable } = await render();
    const gate = new ReplaySubject<boolean>(1);
    router.resetConfig([
      ...router.config,
      { path: 'lenta', component: Blank, canActivate: [() => gate] },
    ]);
    type('cuit');
    const navigation = router.navigateByUrl('/lenta');
    // Sin esperar estabilidad: incluiría la navegación retenida.
    vi.advanceTimersByTime(500);
    gate.next(true);
    gate.complete();
    expect(await navigation).toBe(true);
    await stable();
    expect(router.url).toBe('/lenta');
  });

  it('buscar, cambiar de vista y volver atrás repone la búsqueda en el campo', async () => {
    const { input, type, wait, go, history } = await render();
    type('cuit');
    await wait(300);
    await go('/tickets?view=mine');
    expect(input.value).toBe('');
    await history('back', '/tickets?q=cuit');
    expect(input.value).toBe('cuit');
  });

  for (const delay of [100, 300]) {
    it(`un chip a los ${delay} ms conserva el espacio final del campo`, async () => {
      const { router, input, type, wait, choose } = await render();
      type('error ');
      await wait(delay);
      await choose('Prioridad', 'Alta');
      expect(input.value).toBe('error ');
      expect(router.parseUrl(router.url).queryParamMap.get('q')).toBe('error');
    });
  }

  it('un link de la barra limpia el campo', async () => {
    const { input, type, go, wait } = await render('/tickets?q=cuit&priority=Alta');
    type('cuit nuevo');
    await go('/tickets?view=overdue');
    await wait(500);
    expect(input.value).toBe('');
    expect(calls[calls.length - 1].query).toEqual({ view: 'overdue', pageSize: 25 });
  });

  it('elegir un chip antes de los 300 ms se lleva lo escrito', async () => {
    const { router, input, type, choose, wait } = await render();
    type('cuit');
    await choose('Prioridad', 'Alta');
    await wait(500);
    expect(router.url).toBe('/tickets?priority=Alta&q=cuit');
    expect(input.value).toBe('cuit');
    expect(calls).toHaveLength(2);
  });

  it('cada select ofrece sus opciones', async () => {
    const { select } = await render();
    const options = (name: string) => Array.from(select(name).options, (o) => o.text.trim());
    expect(options('Estado')).toEqual([
      'activos',
      'abiertos',
      'en progreso',
      'en espera',
      'resueltos',
      'cerrados',
      'todos',
    ]);
    expect(options('Prioridad')).toEqual(['todas', 'baja', 'media', 'alta', 'crítica']);
    expect(options('Sistema')).toEqual(['todos', 'Facturación', 'Legajos']);
    expect(options('Orden')).toEqual(['Más urgentes primero', 'Más nuevos primero']);
  });

  it('elegir filtros suma al historial, vuelve a la página 1 y no destruye los controles', async () => {
    const { router, select, choose, chips, last, stable } = await render(
      '/tickets?view=overdue&page=2',
    );
    const navigate = vi.spyOn(router, 'navigate');
    const priority = select('Prioridad');
    priority.focus();

    await choose('Prioridad', 'Critica');
    expect(navigate.mock.lastCall?.[1]?.replaceUrl).toBe(false);
    await choose('Sistema', '1');
    expect(router.url).toBe('/tickets?view=overdue&priority=Critica&systemId=1');
    expect(last()).toEqual({ view: 'overdue', priority: 'Critica', systemId: 1, pageSize: 25 });
    expect(chips()).toEqual(['activos', 'crítica', 'Facturación']);
    // Sigue cargando: el esqueleto no reemplaza a los controles.
    await stable();
    expect(select('Prioridad')).toBe(priority);

    await choose('Sistema', '');
    await choose('Prioridad', '');
    expect(router.url).toBe('/tickets?view=overdue');
  });

  for (const [url, value, expected] of [
    ['/tickets', 'Resuelto', '/tickets?status=Resuelto'],
    ['/tickets?view=mine', 'todos', '/tickets?view=mine&status=todos'],
    ['/tickets?view=unassigned', 'Abierto', '/tickets?view=unassigned&status=Abierto'],
    ['/tickets?view=unassigned', 'Resuelto', '/tickets?status=Resuelto'],
    ['/tickets?view=overdue', 'todos', '/tickets?status=todos'],
    ['/tickets?view=overdue', 'Cerrado', '/tickets?status=Cerrado'],
    ['/tickets?view=waiting&priority=Alta', 'Abierto', '/tickets?priority=Alta&status=Abierto'],
    ['/tickets?view=waiting', 'activos', '/tickets'],
    ['/tickets?view=resolved&systemId=2', 'EnEspera', '/tickets?systemId=2&status=EnEspera'],
  ]) {
    it(`en ${url}, elegir ${value} lleva a ${expected}`, async () => {
      const { router, choose } = await render(url);
      await choose('Estado', value);
      expect(router.url).toBe(expected);
    });
  }

  for (const url of [
    '/tickets',
    '/tickets?view=waiting',
    '/tickets?view=resolved&status=Abierto',
    '/tickets?view=unassigned&status=todos',
  ]) {
    it(`${url} no ofrece quitar ningún filtro`, async () => {
      const { el } = await render(url);
      expect(el.querySelector('.drop')).toBeNull();
    });
  }

  for (const [name, label, rest] of [
    ['estado', 'Estado', '/tickets?view=mine&priority=Alta&systemId=2'],
    ['prioridad', 'Prioridad', '/tickets?view=mine&status=todos&systemId=2'],
    ['sistema', 'Sistema', '/tickets?view=mine&status=todos&priority=Alta'],
  ]) {
    it(`quitar el filtro de ${name} lo saca de la URL y deja el foco en su select`, async () => {
      const { el, router, remove, select, stable } = await render(
        '/tickets?view=mine&status=todos&priority=Alta&systemId=2',
      );
      document.body.appendChild(el);
      remove(name)!.focus();
      remove(name)!.click();
      await stable();
      expect(router.url).toBe(rest);
      expect(remove(name)).toBeNull();
      expect(document.activeElement).toBe(select(label));
      el.remove();
    });
  }

  it('el orden va a la URL y el orden por defecto no', async () => {
    const { el, router, choose, last } = await render('/tickets?page=2');
    await choose('Orden', 'newest');
    expect(router.url).toBe('/tickets?sort=newest');
    expect(last().sort).toBe('newest');
    expect(el.querySelector('.sort span')?.textContent).toBe('Más nuevos primero');
    await choose('Orden', 'urgency');
    expect(router.url).toBe('/tickets');
  });

  it('"Limpiar filtros" vacía el campo de búsqueda', async () => {
    const { el, input, stable } = await render('/tickets?q=nada');
    calls[0].reply.next({ items: [], page: 1, pageSize: 25, total: 0 });
    await stable();
    el.querySelector<HTMLButtonElement>('.empty button')!.click();
    await stable();
    expect(input.value).toBe('');
  });

  it('el Cliente tiene los mismos filtros', async () => {
    role.set('Cliente');
    const { select, chips } = await render();
    expect(chips()).toEqual(['activos', 'todas', 'todos']);
    for (const name of ['Estado', 'Prioridad', 'Sistema', 'Orden']) {
      expect(select(name)).not.toBeNull();
    }
  });
});
