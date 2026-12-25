import { TestBed } from '@angular/core/testing';
import { TicketRowComponent } from './ticket-row.component';
import { TicketListItem } from './ticket.model';

const BASE: TicketListItem = {
  id: 1287,
  title: 'La factura electrónica rechaza CUIT con guiones',
  status: 'EnProgreso',
  priority: 'Critica',
  systemCode: 'FACT',
  systemName: 'Facturación',
  company: 'Distribuidora Paraná Sur',
  createdByName: 'Pablo Giménez',
  assignedToId: 1,
  assignedToName: 'Lucía Ferreyra',
  createdAt: '2026-01-05T12:00:00Z',
  updatedAt: '2026-01-05T12:00:00Z',
  lastReplyAt: '2026-01-05T12:00:00Z',
  waitingMinutes: 12,
  slaMinutes: 60,
};

describe('TicketRowComponent', () => {
  async function render(ticket: Partial<TicketListItem> = {}, active?: boolean) {
    const fixture = TestBed.createComponent(TicketRowComponent);
    fixture.componentRef.setInput('ticket', { ...BASE, ...ticket });
    if (active !== undefined) fixture.componentRef.setInput('active', active);
    const emitted: number[] = [];
    fixture.componentInstance.selected.subscribe((id) => emitted.push(id));
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const get = (selector: string) => el.querySelector<HTMLElement>(selector)!;
    return { fixture, el, get, emitted };
  }

  const press = (el: HTMLElement, key: string) =>
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

  it('muestra número, título, sistema, cliente, prioridad, estado y asignado', async () => {
    const { get } = await render();
    expect(get('.id').textContent).toBe('#1287');
    expect(get('.title').textContent).toBe('La factura electrónica rechaza CUIT con guiones');
    expect(get('.sys').textContent).toBe('FACT');
    expect(get('.client').textContent).toBe('Distribuidora Paraná Sur');
    expect(get('app-priority-tag').textContent).toBe('Crítica');
    expect(get('app-status-badge').textContent).toBe('En progreso');
    expect(get('app-wait-time').textContent).toContain('hace 12 min');
    expect(get('.av').textContent).toBe('LF');
    expect(get('.av').title).toBe('Lucía Ferreyra');
    expect(get('.av').getAttribute('aria-hidden')).toBe('true');
    expect(get('.sr-only').textContent).toBe('Asignado a Lucía Ferreyra');
  });

  it('el clic emite el id', async () => {
    const { el, emitted } = await render();
    el.click();
    expect(emitted).toEqual([1287]);
  });

  it('se enfoca con teclado y Enter pide abrirlo; otra tecla no', async () => {
    const { fixture, el, emitted } = await render();
    const opened: number[] = [];
    fixture.componentInstance.opened.subscribe((id) => opened.push(id));
    expect(el.getAttribute('tabindex')).toBe('0');
    press(el, 'a');
    expect(opened).toEqual([]);
    press(el, 'Enter');
    expect(opened).toEqual([1287]);
    expect(emitted).toEqual([]);
  });

  it('la barra espaciadora emite el id y no desplaza la página', async () => {
    const { el, emitted } = await render();
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    el.dispatchEvent(event);
    expect(emitted).toEqual([1287]);
    expect(event.defaultPrevented).toBe(true);
  });

  it('sin asignado muestra el avatar punteado con "?"', async () => {
    const { get } = await render({ assignedToId: null, assignedToName: null });
    expect(get('.av').classList.contains('none')).toBe(true);
    expect(get('.av').textContent).toBe('?');
    expect(get('.av').title).toBe('Sin asignar');
    expect(get('.av').getAttribute('aria-hidden')).toBe('true');
    expect(get('.sr-only').textContent).toBe('Sin asignar');
  });

  it('sin empresa muestra quién abrió el ticket', async () => {
    const { get } = await render({ company: null, createdByName: 'Martín Acosta' });
    expect(get('.client').textContent).toBe('Martín Acosta');
  });

  it('es una opción y marca la selección con aria-selected', async () => {
    const off = await render();
    expect(off.el.getAttribute('role')).toBe('option');
    expect(off.el.getAttribute('aria-selected')).toBe('false');
    const on = await render({}, true);
    expect(on.el.getAttribute('aria-selected')).toBe('true');
  });

  it('como enlace no tiene selección y la barra no lo abre', async () => {
    const { fixture, el, emitted } = await render();
    expect(el.getAttribute('role')).toBe('option');

    fixture.componentRef.setInput('link', true);
    await fixture.whenStable();
    const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    el.dispatchEvent(space);

    expect(el.getAttribute('role')).toBe('link');
    expect(el.hasAttribute('aria-selected')).toBe(false);
    expect(space.defaultPrevented).toBe(false);
    expect(emitted).toEqual([]);
  });
});
