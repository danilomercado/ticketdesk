import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER } from 'rxjs';
import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';
import { TicketsService } from './features/tickets/tickets.service';

const USER = { id: 1, name: 'Ana', email: 'ana@ticketdesk.test', role: 'Tecnico', company: null };

describe('rutas', () => {
  const auth = { user: () => USER, role: () => USER.role, isLoggedIn: () => true };
  const tickets = { list: () => NEVER, counts: () => NEVER, systems: () => NEVER };

  async function open(url: string) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, withComponentInputBinding()),
        { provide: AuthService, useValue: auth },
        { provide: TicketsService, useValue: tickets },
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    const el = harness.fixture.nativeElement as HTMLElement;
    const screen = () => el.querySelector('main router-outlet + *')?.tagName.toLowerCase();
    return { el, screen, url: () => TestBed.inject(Router).url };
  }

  for (const [url, screen, title] of [
    ['/tickets', 'app-ticket-list', 'Bandeja'],
    ['/tickets/nuevo', 'app-pending', 'Nuevo ticket'],
    ['/tickets/12', 'app-pending', 'Ticket'],
    ['/tickets/12/editar', 'app-pending', 'Editar ticket'],
    ['/admin/tablero', 'app-pending', 'Tablero'],
    ['/admin/usuarios', 'app-pending', 'Usuarios'],
  ]) {
    it(`${url} abre su pantalla dentro del shell, con su título de pestaña`, async () => {
      const view = await open(url);
      expect(view.screen()).toBe(screen);
      expect(view.url()).toBe(url);
      expect(TestBed.inject(Title).getTitle()).toBe(`${title} · TicketDesk`);
    });
  }

  for (const url of [
    '/no/existe',
    '/tickets/0',
    '/tickets/-1',
    '/tickets/1.5',
    '/tickets/abc',
    '/tickets/9999999999',
    '/tickets/abc/editar',
    '/tickets/12/otra',
  ]) {
    it(`${url} muestra el 404 dentro del shell`, async () => {
      const { el, screen } = await open(url);
      expect(screen()).toBe('app-not-found');
      expect(el.querySelectorAll('.side')).toHaveLength(1);
      expect(el.querySelector('main h1')?.textContent).toBe('No encontramos esta página');
      expect(el.querySelector('main .empty p')?.textContent).toBe(
        'Puede que el enlace esté mal o que ya no exista.',
      );
      const back = el.querySelector('main .empty a');
      expect(back?.textContent?.trim()).toBe('Volver a la bandeja');
      expect(back?.getAttribute('href')).toBe('/tickets');
      expect(TestBed.inject(Title).getTitle()).toBe('Página no encontrada · TicketDesk');
    });
  }
});
