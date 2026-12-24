import { TestBed } from '@angular/core/testing';
import { PriorityTagComponent, StatusBadgeComponent } from './ticket-badges.component';
import { TicketPriority, TicketStatus } from './ticket-meta';

const STATUSES: [TicketStatus, string, string][] = [
  ['Abierto', 'Abierto', 'var(--st-abierto)'],
  ['EnProgreso', 'En progreso', 'var(--st-progreso)'],
  ['EnEspera', 'En espera', 'var(--st-espera)'],
  ['Resuelto', 'Resuelto', 'var(--st-resuelto)'],
  ['Cerrado', 'Cerrado', 'var(--st-cerrado)'],
];

const PRIORITIES: [TicketPriority, string][] = [
  ['Baja', 'Baja'],
  ['Media', 'Media'],
  ['Alta', 'Alta'],
  ['Critica', 'Crítica'],
];

describe('StatusBadgeComponent', () => {
  for (const [status, label, color] of STATUSES) {
    it(`${status}: muestra "${label}" con su color`, async () => {
      const fixture = TestBed.createComponent(StatusBadgeComponent);
      fixture.componentRef.setInput('status', status);
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent?.trim()).toBe(label);
      expect(el.style.getPropertyValue('--c')).toBe(color);
    });
  }
});

describe('PriorityTagComponent', () => {
  for (const [priority, label] of PRIORITIES) {
    it(`${priority}: muestra "${label}" y marca la variante`, async () => {
      const fixture = TestBed.createComponent(PriorityTagComponent);
      fixture.componentRef.setInput('priority', priority);
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.textContent?.trim()).toBe(label);
      expect(el.getAttribute('data-p')).toBe(priority);
    });
  }
});
