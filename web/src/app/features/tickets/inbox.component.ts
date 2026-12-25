import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { WIDE_SCREEN } from '../../shared/wide-screen';
import { TicketDetailComponent } from './ticket-detail.component';
import { TicketListComponent } from './ticket-list.component';

/** La bandeja: el listado y, en pantallas anchas, el ticket elegido al costado. */
@Component({
  selector: 'app-inbox',
  imports: [TicketDetailComponent, TicketListComponent],
  templateUrl: './inbox.component.html',
  styleUrl: './inbox.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InboxComponent {
  protected readonly wide = inject(WIDE_SCREEN);
}
