import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { TicketListComponent } from './ticket-list.component';
import { mockTickets } from './tickets.mock';

describe('TicketListComponent', () => {
  async function render() {
    const fixture = TestBed.createComponent(TicketListComponent);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const rows = () => Array.from(el.querySelectorAll<HTMLElement>('app-ticket-row'));
    const text = (selector: string) => el.querySelector(selector)?.textContent?.trim();
    return { fixture, el, rows, text };
  }

  it('renderiza una fila por ticket, en orden, con cantidad y rango', async () => {
    const { rows, text } = await render();
    expect(rows().map((r) => r.querySelector('.id')?.textContent)).toEqual(
      mockTickets().map((t) => `#${t.id}`),
    );
    expect(rows()).toHaveLength(11);
    expect(text('.count')).toBe('11 tickets');
    expect(text('.pager .num')).toBe('1–11 de 11');
  });

  it('con un solo ticket usa el singular, y sin tickets no inventa el rango', async () => {
    const { fixture, rows, text } = await render();
    fixture.componentInstance['tickets'].set(mockTickets().slice(0, 1));
    await fixture.whenStable();
    expect(rows()).toHaveLength(1);
    expect(text('.count')).toBe('1 ticket');
    expect(text('.pager .num')).toBe('1–1 de 1');

    fixture.componentInstance['tickets'].set([]);
    await fixture.whenStable();
    expect(text('.count')).toBe('0 tickets');
    expect(text('.pager .num')).toBe('0–0 de 0');
  });

  it('marca como seleccionada solo la última fila elegida', async () => {
    const { fixture, rows } = await render();
    const selected = () =>
      rows()
        .filter((r) => r.getAttribute('aria-selected') === 'true')
        .map((r) => r.querySelector('.id')?.textContent);
    expect(selected()).toEqual([]);

    rows()[1].click();
    await fixture.whenStable();
    expect(selected()).toEqual(['#1287']);

    rows()[3].click();
    await fixture.whenStable();
    expect(selected()).toEqual(['#1284']);
  });

  it('/tickets muestra el listado dentro del shell y otra URL lo deja vacío', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    const harness = await RouterTestingHarness.create('/tickets');
    const el = harness.fixture.nativeElement as HTMLElement;
    await harness.fixture.whenStable();
    expect(el.querySelectorAll('.side')).toHaveLength(1);
    expect(el.querySelector('main app-ticket-list')).not.toBeNull();

    await harness.navigateByUrl('/tickets/nuevo');
    await harness.fixture.whenStable();
    expect(el.querySelectorAll('.side')).toHaveLength(1);
    expect(el.querySelector('app-ticket-list')).toBeNull();
  });
});
