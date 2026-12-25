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

  it('pide el ticket y sus comentarios', () => {
    const { service, http } = setup();
    service.get(12).subscribe();
    service.comments(12).subscribe();
    expect(http.expectOne('/api/tickets/12').request.method).toBe('GET');
    expect(http.expectOne('/api/tickets/12/comments').request.method).toBe('GET');
    http.verify();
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
