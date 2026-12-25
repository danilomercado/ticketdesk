import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { environment } from '../../../environments/environment';
import { routes } from '../../app.routes';
import { Role } from '../../core/auth/auth.model';
import { errorInterceptor } from '../../core/interceptors/error.interceptor';
import { LoginComponent } from './login.component';

@Component({ template: '' })
class Blank {}

const PASSWORD = 'clave-de-prueba';
const session = (role: Role) => ({
  accessToken: 'token-1',
  expiresAt: '2026-12-24T12:00:00Z',
  user: { id: 1, name: 'Ana', email: 'ana@ticketdesk.test', role, company: null },
});

describe('LoginComponent', () => {
  let el: HTMLElement;
  let harness: RouterTestingHarness;
  let http: HttpTestingController;
  const demoAccounts = environment.demo.accounts;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'login', component: LoginComponent },
          { path: '**', component: Blank },
        ]),
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    el.remove();
    environment.demo.accounts = demoAccounts;
  });

  const get = <T extends HTMLElement = HTMLInputElement>(selector: string) =>
    el.querySelector<T>(selector)!;
  const stable = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  };
  const url = () => TestBed.inject(Router).url;

  async function render(path = '/login') {
    harness = await RouterTestingHarness.create(path);
    el = harness.routeNativeElement!;
    // En el documento, para poder comprobar el foco.
    document.body.appendChild(harness.fixture.nativeElement as HTMLElement);
    await stable();
  }

  function type(selector: string, value: string) {
    const input = get(selector);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  async function send(email = 'ana@ticketdesk.test', password = PASSWORD) {
    type('#l-e', email);
    type('#l-p', password);
    get<HTMLButtonElement>('.submit').click();
    await stable();
  }

  const flush = async (role: Role) => {
    http.expectOne('/api/auth/login').flush(session(role));
    await stable();
  };

  it('abre con los campos vacíos, sin errores y con los textos del diseño', async () => {
    await render();
    expect(get('#l-e').value).toBe('');
    expect(get('#l-p').value).toBe('');
    expect(el.querySelectorAll('.error-text, [role="alert"]')).toHaveLength(0);
    expect(get('h1').textContent).toBe('Ingresar');
    expect(get('#l-e').getAttribute('aria-invalid')).toBe('false');
  });

  it('el error aparece recién al salir del campo', async () => {
    await render();
    type('#l-e', 'mal');
    await stable();
    expect(el.querySelector('#l-e-error')).toBeNull();

    get('#l-e').dispatchEvent(new Event('blur'));
    await stable();
    expect(get('#l-e-error').textContent).toBe('Ingresá un email válido.');
  });

  it('vacío no envía, marca los dos campos y enfoca el email', async () => {
    await render();
    await send('', '');

    http.expectNone('/api/auth/login');
    expect(get('#l-e-error').textContent).toBe('Ingresá un email válido.');
    expect(get('#l-p-error').textContent).toBe('Ingresá tu contraseña.');
    expect(get('#l-e').getAttribute('aria-invalid')).toBe('true');
    expect(get('#l-e').getAttribute('aria-describedby')).toBe('l-e-error');
    expect(get('#l-p').getAttribute('aria-describedby')).toBe('l-p-error');
    expect(document.activeElement).toBe(get('#l-e'));
  });

  for (const [name, email, password, field] of [
    ['email inválido', 'ana', PASSWORD, '#l-e'],
    [
      'email de 255',
      `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(62)}`,
      PASSWORD,
      '#l-e',
    ],
    ['sin contraseña', 'ana@ticketdesk.test', '', '#l-p'],
    ['contraseña de 129', 'ana@ticketdesk.test', 'x'.repeat(129), '#l-p'],
  ]) {
    it(`${name}: no envía y enfoca el campo con error`, async () => {
      await render();
      await send(email, password);

      http.expectNone('/api/auth/login');
      expect(el.querySelector(`${field}-error`)).not.toBeNull();
      expect(document.activeElement).toBe(get(field));
    });
  }

  it('mientras envía deshabilita el botón, muestra el giro y no envía dos veces', async () => {
    await render();
    await send();
    const button = get<HTMLButtonElement>('.submit');

    expect(button.disabled).toBe(true);
    expect(button.querySelector('.spin')).not.toBeNull();
    get<HTMLFormElement>('form').dispatchEvent(new Event('submit'));
    const request = http.expectOne('/api/auth/login');
    expect(request.request.body).toEqual({ email: 'ana@ticketdesk.test', password: PASSWORD });
    request.flush(session('Tecnico'));
    await stable();
  });

  for (const [status, body, message] of [
    [
      401,
      { title: 'Email o contraseña incorrectos.' },
      'Email o contraseña incorrectosRevisá los datos. Si no recordás la contraseña, pedile a un admin que la restablezca.',
    ],
    [429, null, 'Demasiados pedidos. Probá de nuevo en un rato.'],
    [0, null, 'No se pudo conectar con el servidor. Revisá tu conexión.'],
  ] as const) {
    it(`ante ${status} muestra la alerta, vacía la contraseña y la enfoca`, async () => {
      await render();
      await send();
      http.expectOne('/api/auth/login').flush(body, { status, statusText: 'x' });
      await stable();

      const alert = get('[role="alert"]');
      expect(alert.textContent?.replace(/\s+/g, ' ').trim()).toBe(message);
      // Mismo marcado que design/estados.html: título y ayuda solo en el 401.
      expect(alert.querySelector(':scope > div > b + span') !== null).toBe(status === 401);
      expect(get('#l-p').value).toBe('');
      expect(get('#l-e').value).toBe('ana@ticketdesk.test');
      expect(el.querySelector('#l-p-error')).toBeNull();
      expect(document.activeElement).toBe(get('#l-p'));
      expect(get<HTMLButtonElement>('.submit').disabled).toBe(false);
      expect(url()).toBe('/login');

      await send();
      expect(el.querySelector('[role="alert"]')).toBeNull();
      await flush('Tecnico');
    });
  }

  for (const [role, home] of [
    ['Cliente', '/tickets'],
    ['Tecnico', '/tickets'],
    ['Admin', '/admin/tablero'],
  ] as const) {
    it(`${role} entra a ${home}`, async () => {
      await render();
      await send();
      await flush(role);
      expect(url()).toBe(home);
    });
  }

  it('vuelve a un returnUrl interno', async () => {
    await render('/login?returnUrl=%2Ftickets%3Fview%3Doverdue');
    await send();
    await flush('Admin');
    expect(url()).toBe('/tickets?view=overdue');
  });

  it('ignora un returnUrl externo', async () => {
    await render('/login?returnUrl=%2F%2Fevil.com');
    await send();
    await flush('Admin');
    expect(url()).toBe('/admin/tablero');
  });

  it('los botones de demo completan solo el email y enfocan la contraseña', async () => {
    await render();
    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.demo button'));
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Cliente', 'Técnico', 'Admin']);
    const emails = [
      'pablo.gimenez@paranasur.test',
      'tomas.rinaldi@ticketdesk.test',
      'martin.acosta@ticketdesk.test',
    ];
    for (const [index, button] of buttons.entries()) {
      button.click();
      await stable();
      expect(get('#l-e').value).toBe(emails[index]);
      expect(get('#l-p').value).toBe('');
      expect(document.activeElement).toBe(get('#l-p'));
    }
    http.expectNone('/api/auth/login');
  });

  it('sin cuentas de demo no hay botones ni texto', async () => {
    environment.demo.accounts = [];
    await render();
    expect(el.querySelector('.demo')).toBeNull();
  });

  it('la columna ilustrativa tiene cinco filas y queda fuera del foco y del lector', async () => {
    await render();
    const art = get<HTMLElement>('.login-art');
    expect(art.getAttribute('aria-hidden')).toBe('true');
    expect(art.hasAttribute('inert')).toBe(true);
    expect(art.querySelectorAll('app-ticket-row')).toHaveLength(5);
    expect(art.querySelectorAll('app-ticket-row.unread')).toHaveLength(2);
    expect(art.querySelector('[aria-selected="true"]')?.textContent).toContain('#1287');
  });

  it('la ruta /login de la app no usa el shell', async () => {
    TestBed.resetTestingModule().configureTestingModule({
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    await render();
    const root = harness.fixture.nativeElement as HTMLElement;
    expect(root.querySelector('app-login')).not.toBeNull();
    expect(root.querySelector('.side')).toBeNull();
  });

  it('anuncia los campos obligatorios sin validación nativa', async () => {
    await render();

    expect(document.querySelectorAll('input[aria-required="true"]').length).toBe(2);
    expect(document.querySelector('input[required]')).toBeNull();
  });
});
