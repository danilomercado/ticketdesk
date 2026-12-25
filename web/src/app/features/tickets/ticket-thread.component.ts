import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { Role } from '../../core/auth/auth.model';
import { clockTime, dayTime, isSameDay } from '../../shared/dates';
import { initials } from '../../shared/initials';
import { ROLE_LABELS } from '../../shared/role-labels';
import { TICKET_STATUS } from '../../shared/ticket-meta';
import { CommentItem, TicketDetail } from './ticket.model';

interface Entry {
  at: string;
  /** Solo los mensajes tienen autor; sin él es un cambio de estado. */
  author?: string;
  role?: Role;
  internal?: boolean;
  text: string;
}

/** La conversación: descripción, comentarios y cambios de estado en una sola línea de tiempo. */
@Component({
  selector: 'app-ticket-thread',
  template: `
    <div class="thread">
      @for (entry of entries(); track $index) {
        @if (entry.author; as author) {
          <div
            class="msg"
            [class.client]="entry.role === 'Cliente'"
            [class.internal]="entry.internal"
          >
            <span class="av lg" aria-hidden="true">{{ entry.initials }}</span>
            <header>
              <b>{{ author }}</b>
              @if (entry.role; as role) {
                <span>{{ roles[role] }}</span>
              }
              <time class="num" [attr.datetime]="entry.at">{{ entry.when }}</time>
              @if (entry.internal) {
                <span class="tag internal">Nota interna</span>
              } @else if (entry.role && entry.role !== 'Cliente' && !$first) {
                <span class="tag public">Al cliente</span>
              }
            </header>
            <div class="body">
              <p>{{ entry.text }}</p>
            </div>
          </div>
        } @else {
          <div class="event">
            <span
              >{{ entry.text }}, <time [attr.datetime]="entry.at">{{ entry.when }}</time></span
            >
          </div>
        }
      }
    </div>
  `,
  styleUrl: './ticket-thread.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketThreadComponent {
  readonly ticket = input.required<TicketDetail>();
  readonly comments = input.required<CommentItem[]>();
  protected readonly roles = ROLE_LABELS;

  protected readonly entries = computed(() => {
    const ticket = this.ticket();
    const description: Entry = {
      at: ticket.createdAt,
      author: ticket.createdByName,
      // Solo los Clientes tienen empresa. De un autor del equipo, el rol se sabe si además comentó.
      role: ticket.company
        ? 'Cliente'
        : this.comments().find((c) => c.authorId === ticket.createdById)?.authorRole,
      text: ticket.description,
    };
    const comments = this.comments().map((comment): Entry => ({
      at: comment.createdAt,
      author: comment.authorName,
      role: comment.authorRole,
      internal: comment.isInternal,
      text: comment.body,
    }));
    // El alta queda en el historial sin cambiar de estado: no es un evento de la conversación.
    const changes = ticket.history
      .filter((change) => change.from !== change.to)
      .map((change): Entry => ({
        at: change.changedAt,
        text: `${change.changedByName} cambió el estado a ${TICKET_STATUS[change.to].label}`,
      }));

    // El orden es estable: a igual fecha, la descripción queda primera.
    const sorted = [description, ...comments, ...changes].sort(
      (a, b) => Date.parse(a.at) - Date.parse(b.at),
    );
    return sorted.map((entry, i) => ({
      ...entry,
      initials: initials(entry.author ?? ''),
      // El día se escribe solo cuando cambia respecto del elemento anterior.
      when: i && isSameDay(entry.at, sorted[i - 1].at) ? clockTime(entry.at) : dayTime(entry.at),
    }));
  });
}
