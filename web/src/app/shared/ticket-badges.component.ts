import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TICKET_PRIORITY, TICKET_STATUS, TicketPriority, TicketStatus } from './ticket-meta';

// El propio host hace de <span> del prototipo: no hay envoltorio que agregue altura o espacio.
@Component({
  selector: 'app-status-badge',
  template: '{{ meta().label }}',
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 500;
      white-space: nowrap;
    }
    :host::before {
      content: '';
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--c);
      flex: none;
    }
  `,
  host: { '[style.--c]': 'meta().color' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatusBadgeComponent {
  readonly status = input.required<TicketStatus>();
  protected readonly meta = computed(() => TICKET_STATUS[this.status()]);
}

@Component({
  selector: 'app-priority-tag',
  template: '{{ label() }}',
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      height: 20px;
      padding: 0 7px;
      border-radius: var(--r-sm);
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
      border: 1px solid var(--line-2);
      color: var(--ink-2);
    }
    :host([data-p='Critica']) {
      background: var(--late);
      border-color: var(--late);
      color: #fff;
    }
    :host([data-p='Alta']) {
      border-color: #e0b4b4;
      color: var(--late);
    }
    :host([data-p='Baja']) {
      color: var(--ink-3);
      border-style: dashed;
    }
  `,
  host: { '[attr.data-p]': 'priority()' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PriorityTagComponent {
  readonly priority = input.required<TicketPriority>();
  protected readonly label = computed(() => TICKET_PRIORITY[this.priority()].label);
}
