import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { toListQuery } from '../../shared/ticket-views';
import { TicketsService } from './tickets.service';

describe('TicketsService', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    return {
      service: TestBed.inject(TicketsService),
      http: TestBed.inject(HttpTestingController),
    };
  }

  it('manda la vista, los estados repetidos, el sistema y el tamaño de página', () => {
    const { service, http } = setup();
    service.list(toListQuery({ view: 'mine' })).subscribe();
    service.list(toListQuery({ view: 'active', systemId: 4 })).subscribe();
    const states = 'status=Abierto&status=EnProgreso&status=EnEspera';
    http.expectOne(`/api/tickets?view=mine&${states}&pageSize=25`);
    http.expectOne(`/api/tickets?${states}&pageSize=25&systemId=4`);
    http.verify();
  });

  it('codifica la búsqueda para que no corte la consulta', () => {
    const { service, http } = setup();
    const q = `a&b=1#c%20+"d" 'e'`;
    service.list(toListQuery({ view: 'resolved', q })).subscribe();
    const request = http.expectOne((r) => r.url === '/api/tickets').request;
    expect(request.params.get('q')).toBe(q);
    const sent = new URL(request.urlWithParams, 'http://x').searchParams;
    expect(sent.get('q')).toBe(q);
    expect([...sent.keys()]).toEqual(['view', 'pageSize', 'q']);
  });

  it('pide el ticket y sus comentarios', () => {
    const { service, http } = setup();
    service.get(12).subscribe();
    service.comments(12).subscribe();
    expect(http.expectOne('/api/tickets/12').request.method).toBe('GET');
    expect(http.expectOne('/api/tickets/12/comments').request.method).toBe('GET');
    http.verify();
  });

  it('responder y cambiar el estado avisan el cambio solo cuando la API confirma', () => {
    const { service, http } = setup();
    let changes = 0;
    service.changes.subscribe(() => changes++);
    service.addComment(12, { body: 'Hola', isInternal: true }).subscribe();
    service.changeStatus(12, 'EnEspera').subscribe({ error: () => undefined });
    const comment = http.expectOne('/api/tickets/12/comments');
    expect(comment.request.body).toEqual({ body: 'Hola', isInternal: true });
    const status = http.expectOne('/api/tickets/12/status');
    expect(status.request.method).toBe('PATCH');
    expect(status.request.body).toEqual({ status: 'EnEspera' });
    expect(changes).toBe(0);
    comment.flush({});
    status.flush({}, { status: 409, statusText: 'Conflict' });
    expect(changes).toBe(1);
  });

  it('asigna y desasigna mandando siempre el campo', () => {
    const { service, http } = setup();
    service.assign(12, null).subscribe();
    const request = http.expectOne('/api/tickets/12/assignee').request;
    expect(request.method).toBe('PATCH');
    expect(request.body).toStrictEqual({ assignedToId: null });
  });

  it('borra con DELETE y avisa el cambio', () => {
    const { service, http } = setup();
    let changes = 0;
    service.changes.subscribe(() => changes++);
    service.delete(12).subscribe();
    const request = http.expectOne('/api/tickets/12');
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });
    expect(changes).toBe(1);
  });

  it('pide cantidades y sistemas', () => {
    const { service, http } = setup();
    service.counts().subscribe();
    service.systems().subscribe();
    expect(http.expectOne('/api/tickets/counts').request.method).toBe('GET');
    expect(http.expectOne('/api/systems').request.method).toBe('GET');
    http.verify();
  });
});
