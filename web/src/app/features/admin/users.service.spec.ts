import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { UsersService } from './users.service';

describe('UsersService', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    return {
      users: TestBed.inject(UsersService),
      http: TestBed.inject(HttpTestingController),
    };
  }

  it('pide el listado con los filtros como query params', () => {
    const { users, http } = setup();

    users.list({ role: 'Cliente', q: 'ana & co', page: 2, pageSize: 10 }).subscribe();

    const request = http.expectOne((r) => r.url === '/api/users');
    expect(request.request.method).toBe('GET');
    expect(request.request.params.toString()).toBe(
      'role=Cliente&q=ana%20%26%20co&page=2&pageSize=10',
    );
    http.verify();
  });

  it('el alta y la edición avisan que algo cambió solo si salen bien', () => {
    const { users, http } = setup();
    let changes = 0;
    users.changes.subscribe(() => changes++);
    const body = { name: 'Ana', email: 'ana@ticketdesk.test', role: 'Admin' as const };

    users.create({ ...body, password: 'clave-de-prueba' }).subscribe();
    http.expectOne({ method: 'POST', url: '/api/users' }).flush({});
    users.update(4, { ...body, isActive: true }).subscribe();
    http.expectOne({ method: 'PUT', url: '/api/users/4' }).flush({});
    users.update(4, { ...body, isActive: true }).subscribe({ error: () => undefined });
    http.expectOne('/api/users/4').flush(null, { status: 409, statusText: 'Conflict' });

    expect(changes).toBe(2);
    http.verify();
  });

  it('la baja es un DELETE y también avisa', () => {
    const { users, http } = setup();
    let changes = 0;
    users.changes.subscribe(() => changes++);

    users.deactivate(4).subscribe();
    http.expectOne({ method: 'DELETE', url: '/api/users/4' }).flush(null);

    expect(changes).toBe(1);
    http.verify();
  });

  it('restablecer la contraseña es un PUT aparte que no recarga el listado', () => {
    const { users, http } = setup();
    let changes = 0;
    users.changes.subscribe(() => changes++);

    users.resetPassword(4, 'clave-de-prueba').subscribe();
    const request = http.expectOne({ method: 'PUT', url: '/api/users/4/password' });
    request.flush(null);

    expect(request.request.body).toEqual({ password: 'clave-de-prueba' });
    expect(changes).toBe(0);
    http.verify();
  });
});
