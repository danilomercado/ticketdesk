import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import {
  LucideChevronDown,
  LucideChevronLeft,
  LucideChevronRight,
  LucideDynamicIcon,
  LucideFunnel,
  LucideSearch,
} from '@lucide/angular';
import { TicketRowComponent } from './ticket-row.component';
import { mockTickets } from './tickets.mock';

// Orden, búsqueda, chips y paginador todavía no hacen nada: llegan en T6.1 y T6.4.
@Component({
  selector: 'app-ticket-list',
  imports: [LucideDynamicIcon, TicketRowComponent],
  templateUrl: './ticket-list.component.html',
  styleUrl: './ticket-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketListComponent {
  protected readonly tickets = signal(mockTickets());
  protected readonly selectedId = signal<number | null>(null);

  protected readonly countLabel = computed(() => {
    const count = this.tickets().length;
    return count === 1 ? '1 ticket' : `${count} tickets`;
  });
  protected readonly range = computed(() => {
    const count = this.tickets().length;
    return `${Math.min(1, count)}–${count} de ${count}`;
  });

  protected readonly downIcon = LucideChevronDown;
  protected readonly searchIcon = LucideSearch;
  protected readonly filterIcon = LucideFunnel;
  protected readonly prevIcon = LucideChevronLeft;
  protected readonly nextIcon = LucideChevronRight;
}
