import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { duration, shortDate } from './dates';
import { TICKET_STATUS, TicketStatus } from './ticket-meta';

/** Tiempo sin respuesta al cliente contra el plazo; en resueltos y cerrados, solo la fecha. */
@Component({
  selector: 'app-wait-time',
  template: `
    @if (active()) {
      <span class="bar" aria-hidden="true" [style.--f]="width()"></span>
    }
    {{ text() }}
    @if (level() === 'warn') {
      <span class="sr-only">, por vencer</span>
    }
  `,
  styles: `
    :host {
      /* Contiene al .sr-only, que es absoluto, dentro de listas con scroll. */
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font: 500 12.5px var(--mono);
      color: var(--ink-2);
      white-space: nowrap;
    }
    /* En el detalle la celda es angosta en el celular: ahí puede partirse. */
    :host(.wrap) {
      white-space: normal;
    }
    :host(.warn) {
      color: var(--warn);
    }
    :host(.late) {
      color: var(--late);
      font-weight: 600;
    }
    .bar {
      width: 36px;
      height: 4px;
      border-radius: 2px;
      background: var(--sunken);
      position: relative;
      overflow: hidden;
      flex: none;
    }
    .bar::after {
      content: '';
      position: absolute;
      inset: 0 auto 0 0;
      width: var(--f);
      background: currentColor;
      border-radius: 2px;
    }
  `,
  host: {
    '[class.wrap]': "format() === 'detail'",
    '[class.warn]': "level() === 'warn'",
    '[class.late]': "level() === 'late'",
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WaitTimeComponent {
  readonly status = input.required<TicketStatus>();
  readonly waitingMinutes = input.required<number | null>();
  readonly slaMinutes = input.required<number>();
  readonly lastReplyAt = input.required<string | null>();
  readonly updatedAt = input.required<string>();
  readonly format = input<'list' | 'detail'>('list');

  protected readonly active = computed(() => TICKET_STATUS[this.status()].active);
  private readonly minutes = computed(() => this.waitingMinutes() ?? 0);
  private readonly fraction = computed(() => Math.min(this.minutes() / this.slaMinutes(), 1));
  protected readonly width = computed(() => `${Math.round(this.fraction() * 100)}%`);

  protected readonly level = computed(() => {
    if (!this.active()) return 'normal';
    const fraction = this.fraction();
    return fraction >= 1 ? 'late' : fraction >= 0.75 ? 'warn' : 'normal';
  });

  protected readonly text = computed(() => {
    if (!this.active()) return shortDate(this.updatedAt());
    const waited = duration(this.minutes());
    let text = `${waited} de ${duration(this.slaMinutes())}`;
    if (this.format() === 'list') {
      text = this.lastReplyAt() === null ? 'sin respuesta' : `hace ${waited}`;
    }
    return this.level() === 'late' ? `${text}, vencido` : text;
  });
}
