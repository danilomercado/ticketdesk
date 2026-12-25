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
});
