import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { initials } from '../../shared/initials';
import { PriorityTagComponent, StatusBadgeComponent } from '../../shared/ticket-badges.component';
import { WaitTimeComponent } from '../../shared/wait-time.component';
import { TicketListItem } from './ticket.model';

// El host es la fila (.row del prototipo), así la grilla y la selección viven en un solo elemento.
@Component({
  selector: 'app-ticket-row',
  imports: [PriorityTagComponent, StatusBadgeComponent, WaitTimeComponent],
  template: `
    @let t = ticket();
    @if (t.assignedToName; as name) {
      <span class="av" aria-hidden="true" [title]="name">{{ assigneeInitials() }}</span>
      <span class="sr-only">Asignado a {{ name }}</span>
    } @else {
      <span class="av none" aria-hidden="true" title="Sin asignar">?</span>
      <span class="sr-only">Sin asignar</span>
    }
    <div class="l1">
      <span class="id">#{{ t.id }}</span
      ><span class="title">{{ t.title }}</span>
    </div>
    <div class="r1">
      <app-wait-time
        [status]="t.status"
        [waitingMinutes]="t.waitingMinutes"
        [slaMinutes]="t.slaMinutes"
        [lastReplyAt]="t.lastReplyAt"
        [updatedAt]="t.updatedAt"
      />
    </div>
    <div class="l2">
      <span class="sys">{{ t.systemCode }}</span><span class="client">{{
        t.company ?? t.createdByName
      }}</span>
    </div>
    <div class="r2">
      <app-priority-tag [priority]="t.priority" />
      <app-status-badge [status]="t.status" />
    </div>
  `,
  styles: `
    :host {
      /* Contiene al texto oculto: suelto, alargaría la página. */
      position: relative;
      display: grid;
      grid-template-columns: 26px minmax(0, 1fr) auto;
      gap: 4px 12px;
      padding: 12px 20px 12px 16px;
      border-bottom: 1px solid var(--line);
      border-left: 3px solid transparent;
      cursor: pointer;
      scroll-margin: 52px 0 64px;
    }
    :host(:hover) {
      background: var(--hover);
    }
    :host([aria-selected='true']) {
      background: var(--select);
      border-left-color: var(--accent);
    }
    /* Hacia adentro: el contenedor con scroll recortaría el contorno. */
    :host(:focus-visible) {
      outline-offset: -2px;
    }
    .av {
      grid-row: span 2;
      margin-top: 1px;
    }
    .l1 {
      display: flex;
      gap: 10px;
      align-items: baseline;
      min-width: 0;
    }
    .id {
      font: 500 12.5px var(--mono);
      color: var(--ink-3);
      flex: none;
    }
    .title {
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    :host(.unread) .title {
      font-weight: 650;
    }
    .l2 {
      display: flex;
      gap: 12px;
      align-items: center;
      color: var(--ink-3);
      font-size: 12.5px;
      min-width: 0;
    }
    .client {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .r1 {
      justify-self: end;
    }
    .r2 {
      justify-self: end;
      display: flex;
      gap: 8px;
      align-items: center;
    }

    @media (max-width: 760px) {
      :host {
        /* Acá el espacio de las barras fijas lo reserva la página (scroll-padding). */
        scroll-margin: 0;
        padding: 12px 16px 12px 13px;
        grid-template-columns: 26px minmax(0, 1fr);
      }
      .r1 {
        grid-column: 2;
        grid-row: 3;
        justify-self: start;
      }
      .r2 {
        grid-column: 2;
        grid-row: 4;
        justify-self: start;
      }
      .title {
        white-space: normal;
      }
    }
  `,
  host: {
    '[attr.role]': "link() ? 'link' : 'option'",
    '[attr.tabindex]': 'tabbable() ? 0 : -1',
    '[attr.aria-selected]': 'link() ? null : active()',
    '[class.unread]': 'unread()',
    '(click)': 'select()',
    '(keydown.enter)': 'open()',
    '(keydown.space)': 'selectWithSpace($event)',
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketRowComponent {
  readonly ticket = input.required<TicketListItem>();
  readonly active = input(false);
  readonly unread = input(false);
  /** Fuera de una lista de selección (tablero): se anuncia como enlace que abre el ticket. */
  readonly link = input(false, { transform: booleanAttribute });
  /** La lista tiene una sola parada de Tab. */
  readonly tabbable = input(true);
  /** Clic o espacio. */
  readonly selected = output<number>();
  /** Enter: el detalle completo. */
  readonly opened = output<number>();

  protected readonly assigneeInitials = computed(() =>
    initials(this.ticket().assignedToName ?? ''),
  );

  // La barra espaciadora, además de elegir, desplazaría la página.
  protected selectWithSpace(event: Event): void {
    // En un enlace la barra desplaza la página, como siempre.
    if (this.link()) return;
    event.preventDefault();
    this.select();
  }

  protected open(): void {
    this.opened.emit(this.ticket().id);
  }

  protected select(): void {
    this.selected.emit(this.ticket().id);
  }
}
