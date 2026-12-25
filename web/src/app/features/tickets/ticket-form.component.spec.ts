import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { Role } from '../../core/auth/auth.model';
import { ApiError } from '../../core/http/api-error';
import { detail } from './ticket-detail.fixtures';
import { TicketFormComponent } from './ticket-form.component';
import { AssignableUser, SystemItem, TicketDetail, TicketRequest } from './ticket.model';
import { TicketsService } from './tickets.service';

const SYSTEMS: SystemItem[] = [
  { id: 1, code: 'FACT', name: 'Facturación' },
  { id: 2, code: 'RRHH', name: 'Legajos' },
];
const ASSIGNEES: AssignableUser[] = [{ id: 3, name: 'Lucía Ferreyra' }];
const DESCRIPTION = 'El botón Excel baja un archivo vacío.';

describe('TicketFormComponent', () => {
  let systems: Subject<SystemItem[]>[];
  let assignees: Subject<AssignableUser[]>[];
  let creations: { body: TicketRequest; response: Subject<TicketDetail> }[];

  const pending = <T>(list: Subject<T>[]) => {
    const subject = new Subject<T>();
    list.push(subject);
    return subject;
  };
  const tickets = {
    systems: () => pending(systems),
    assignees: () => pending(assignees),
    create: (body: TicketRequest) => {
      const response = new Subject<TicketDetail>();
      creations.push({ body, response });
      return response;
    },
  };

  beforeEach(() => {
    systems = [];
    assignees = [];
    creations = [];
  });

  async function render(role: Role = 'Cliente', url = '/tickets/nuevo') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'tickets/nuevo', component: TicketFormComponent },
          { path: '**', children: [] },
        ]),
        { provide: TicketsService, useValue: tickets },
        { provide: AuthService, useValue: { role: () => role } },
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    const el = harness.routeNativeElement!;
    const stable = () => harness.fixture.whenStable();
    const get = <T extends HTMLElement = HTMLElement>(selector: string) =>
      el.querySelector<T>(selector)!;
    const has = (selector: string) => el.querySelector(selector) !== null;
    const text = (selector: string) => get(selector)?.textContent?.replace(/\s+/g, ' ').trim();
    const load = async () => {
      systems.at(-1)!.next(SYSTEMS);
      systems.at(-1)!.complete();
      assignees.at(-1)?.next(ASSIGNEES);
      assignees.at(-1)?.complete();
      await stable();
    };
    const type = async (field: 'title' | 'description', value: string) => {
      const input = get<HTMLInputElement>(`#f-${field}`);
      input.value = value;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('blur'));
      await stable();
    };
    const choose = async (field: 'systemId' | 'assignedToId', label: string) => {
      const select = get<HTMLSelectElement>(`#f-${field}`);
      select.selectedIndex = Array.from(select.options).findIndex((o) => o.text === label);
      select.dispatchEvent(new Event('change'));
      await stable();
    };
    const fill = async () => {
      await type('title', 'Exportación vacía');
      await choose('systemId', 'Legajos');
      await type('description', DESCRIPTION);
    };
    const submit = async () => {
      get('button.btn-primary').click();
      await stable();
    };
    const reject = async (error: ApiError) => {
      creations.at(-1)!.response.error(error);
      await stable();
    };
    await stable();
    document.body.appendChild(el);
    return { el, get, has, text, load, type, choose, fill, submit, reject, stable };
  }

  afterEach(() => document.body.replaceChildren());

  it('arranca sin sistema y en prioridad Media', async () => {
    const { get, text, load } = await render();
    expect(text('[aria-busy]')).toBe('Cargando el formulario');
    await load();
    expect(text('h1')).toBe('Nuevo ticket');
    expect(text('.crumbs')).toBe('Mis tickets/Nuevo');
    const system = get<HTMLSelectElement>('#f-systemId');
    expect(system.options[system.selectedIndex].text).toBe('Elegí un sistema');
    expect(text('label:has(input:checked)')).toBe('MediaRetrasa el trabajo');
    expect(text('.hint .num')).toBe('0 / 4000');
  });

  it('el Cliente no ve "Asignado a" ni pide la lista de asignables', async () => {
    const { has, el, load } = await render('Cliente');
    await load();
    expect(assignees).toHaveLength(0);
    expect(has('#f-assignedToId')).toBe(false);
    expect(el.textContent).not.toContain('Asignado a');
  });

  for (const role of ['Tecnico', 'Admin'] as const) {
    it(`${role} ve "Asignado a" con "Sin asignar" elegido`, async () => {
      const { get, text, load } = await render(role);
      await load();
      expect(assignees).toHaveLength(1);
      expect(text('label[for="f-assignedToId"]')).toBe('Asignado a');
      const select = get<HTMLSelectElement>('#f-assignedToId');
      expect(Array.from(select.options, (o) => o.text)).toEqual(['Sin asignar', 'Lucía Ferreyra']);
      expect(select.selectedIndex).toBe(0);
      expect(text('.crumbs')).toBe('Bandeja/Nuevo');
    });
  }

  it('no envía un formulario inválido: marca los campos y enfoca el primero', async () => {
    const { get, has, text, load, submit, type } = await render();
    await load();
    expect(has('.error-text')).toBe(false);
    await submit();
    expect(creations).toHaveLength(0);
    expect(text('#f-title-err')).toBe('Escribí un título de al menos 8 caracteres.');
    expect(text('#f-systemId-err')).toBe('Elegí el sistema afectado.');
    expect(text('#f-description-err')).toBe('Contá el problema en al menos 20 caracteres.');
    for (const field of ['title', 'systemId', 'description']) {
      expect(get(`#f-${field}`).getAttribute('aria-invalid')).toBe('true');
      expect(get(`#f-${field}`).getAttribute('aria-describedby')).toContain(`f-${field}-err`);
    }
    expect(document.activeElement).toBe(get('#f-title'));

    await type('title', 'Un título válido');
    await submit();
    expect(document.activeElement).toBe(get('#f-systemId'));
  });

  for (const [field, value, message] of [
    ['title', `  ${'a'.repeat(7)}      `, 'Escribí un título de al menos 8 caracteres.'],
    ['title', `  ${'a'.repeat(8)}  `, null],
    ['title', ` ${'a'.repeat(120)} `, null],
    ['title', 'a'.repeat(121), 'El título puede tener hasta 120 caracteres.'],
    ['description', `${'a'.repeat(19)}     `, 'Contá el problema en al menos 20 caracteres.'],
    ['description', `\n${'a'.repeat(20)}\n`, null],
    ['description', ` ${'a'.repeat(4000)} `, null],
    ['description', 'a'.repeat(4001), 'La descripción puede tener hasta 4000 caracteres.'],
  ] as const) {
    it(`${field} de ${value.trim().length} (con espacios ${value.length}): ${message ?? 'válido'}`, async () => {
      const { has, text, load, type } = await render();
      await load();
      await type(field, value);
      expect(has(`#f-${field}-err`) ? text(`#f-${field}-err`) : null).toBe(message);
      if (field === 'description') {
        expect(text('.hint .num')).toBe(`${value.trim().length} / 4000`);
      }
    });
  }

  it('como Cliente manda exactamente esos campos, recortados', async () => {
    const { load, type, choose, submit } = await render('Cliente');
    await load();
    await type('title', '  Exportación vacía  ');
    await choose('systemId', 'Legajos');
    await type('description', `\n${DESCRIPTION}\n `);
    await submit();
    expect(creations.map((c) => c.body)).toStrictEqual([
      { title: 'Exportación vacía', description: DESCRIPTION, priority: 'Media', systemId: 2 },
    ]);
  });

  for (const [label, assignedToId] of [
    ['Sin asignar', null],
    ['Lucía Ferreyra', 3],
  ] as const) {
    it(`el equipo manda además el asignado (${label})`, async () => {
      const { get, load, fill, choose, submit } = await render('Tecnico');
      await load();
      await fill();
      await choose('assignedToId', label);
      get('.radio-cards label:last-child input').click();
      await submit();
      expect(creations[0].body).toStrictEqual({
        title: 'Exportación vacía',
        description: DESCRIPTION,
        priority: 'Critica',
        systemId: 2,
        assignedToId,
      });
    });
  }

  it('mientras guarda no reenvía; al crear va al detalle reemplazando el formulario', async () => {
    const { get, text, load, fill, submit, stable } = await render();
    await load();
    await fill();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    await submit();
    expect(get<HTMLButtonElement>('button.btn-primary').disabled).toBe(true);
    expect(text('button.btn-primary')).toBe('Creando…');
    expect(get('button.btn-primary .spin')).not.toBeNull();
    get('form').dispatchEvent(new Event('submit'));
    expect(creations).toHaveLength(1);

    creations[0].response.next(detail({ id: 40 }));
    await stable();
    expect(navigate).toHaveBeenCalledWith(['/tickets', 40], {
      queryParamsHandling: 'preserve',
      replaceUrl: true,
    });
    expect(TestBed.inject(Router).url).toBe('/tickets/40');
  });

  it('si se va antes de la respuesta, no lo lleva al detalle', async () => {
    const { load, fill, submit } = await render();
    await load();
    await fill();
    await submit();
    await TestBed.inject(Router).navigateByUrl('/tickets');
    expect(creations[0].response.observed).toBe(false);
  });

  it('un 400 por campo va a cada campo en español, sin alerta y sin perder lo escrito', async () => {
    const { get, has, text, load, fill, submit, reject, type } = await render('Tecnico');
    await load();
    await fill();
    await submit();
    await reject(
      new ApiError(400, 'Revisá los datos ingresados.', {
        description: ['The field Description must be a string.'],
        systemId: ['El sistema no existe o está inactivo.'],
        assignedToId: ['x'],
      }),
    );
    expect(text('#f-systemId-err')).toBe('El sistema no existe o está inactivo.');
    expect(text('#f-assignedToId-err')).toBe(
      'El asignado tiene que ser un técnico o admin activo.',
    );
    expect(text('#f-description-err')).toBe(
      'La descripción tiene que tener entre 20 y 4000 caracteres.',
    );
    expect(has('[role="alert"]')).toBe(false);
    expect(document.activeElement).toBe(get('#f-systemId'));
    expect(get<HTMLInputElement>('#f-title').value).toBe('Exportación vacía');
    expect(get<HTMLButtonElement>('button.btn-primary').disabled).toBe(false);
    // Al corregir el campo se va su error.
    await type('description', `${DESCRIPTION} Otra vez.`);
    expect(has('#f-description-err')).toBe(false);
  });

  for (const [name, error] of [
    ['403', new ApiError(403, 'Solo el equipo puede asignar tickets.')],
    ['500', new ApiError(500, 'El servidor tuvo un problema.')],
    ['400 sin campo conocido', new ApiError(400, 'Revisá los datos ingresados.', { $: ['x'] })],
  ] as const) {
    it(`${name}: alerta con foco, lo escrito queda y se puede reintentar`, async () => {
      const { get, text, load, fill, submit, reject } = await render();
      await load();
      await fill();
      await submit();
      await reject(error);
      expect(text('[role="alert"] b')).toBe('No pudimos crear el ticket');
      expect(text('[role="alert"] span')).toBe(error.message);
      expect(document.activeElement).toBe(get('[role="alert"]'));
      expect(get<HTMLTextAreaElement>('#f-description').value).toBe(DESCRIPTION);
      await submit();
      expect(creations).toHaveLength(2);
    });
  }

  it('sin la lista de sistemas no hay formulario; "Reintentar" la vuelve a pedir', async () => {
    const { get, has, text, load, stable } = await render();
    systems[0].error(new ApiError(500, 'Falló.'));
    await stable();
    expect(has('form')).toBe(false);
    expect(text('[role="alert"] b')).toBe('No pudimos cargar el formulario');
    get('[role="alert"] button').click();
    await stable();
    expect(systems).toHaveLength(2);
    expect(document.activeElement).toBe(get('h1'));
    await load();
    expect(has('form')).toBe(true);
  });
});
