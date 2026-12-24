import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TICKET_STATUS, TicketStatus } from './ticket-meta';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 120) return minutes === 60 ? '1 h' : `1 h ${minutes - 60}`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  const days = Math.round(minutes / 1440);
  return days === 1 ? '1 día' : `${days} días`;
}

// Fecha en hora local; "ayer" es el día de calendario anterior, no las últimas 24 horas.
function shortDate(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const two = (n: number) => String(n).padStart(2, '0');
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`;
  if (date.toDateString() === now.toDateString()) return `hoy ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `ayer ${time}`;
  const day = `${date.getDate()} ${MONTHS[date.getMonth()]}`;
  return date.getFullYear() === now.getFullYear() ? day : `${day} ${date.getFullYear()}`;
}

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
