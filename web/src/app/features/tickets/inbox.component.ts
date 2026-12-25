import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { ConfirmDialogComponent } from '../../shared/confirm-dialog.component';
import { WIDE_SCREEN } from '../../shared/wide-screen';
import { InboxKey, InboxKeysDirective } from './inbox-keys.directive';
import { TicketDetailComponent } from './ticket-detail.component';
import { TicketListComponent } from './ticket-list.component';

/** La bandeja: el listado y, en pantallas anchas, el ticket elegido al costado. */
@Component({
  selector: 'app-inbox',
  imports: [ConfirmDialogComponent, InboxKeysDirective, TicketDetailComponent, TicketListComponent],
  templateUrl: './inbox.component.html',
  styleUrl: './inbox.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InboxComponent {
  protected readonly wide = inject(WIDE_SCREEN);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly list = viewChild.required(TicketListComponent);
  private readonly preview = viewChild(TicketDetailComponent);
  private readonly discard = viewChild.required<ConfirmDialogComponent>('discard');
  protected readonly canChangeStatus = computed(() => this.preview()?.canChangeStatus() ?? false);
  /** El cambio de ticket que espera confirmación. */
  protected pending?: () => void;

  protected onKey(key: InboxKey): void {
    switch (key) {
      case 'next':
        return this.step(1);
      case 'previous':
        return this.step(-1);
      case 'assign':
        return this.preview()?.assignToMe();
      case 'status':
        return this.preview()?.openStatus();
      case 'reply':
        return this.preview()?.focusReply();
      case 'search':
        this.host.nativeElement.querySelector<HTMLInputElement>('.search input')?.focus();
    }
  }

  /** El foco va a la fila: así no se pierde al cambiar lo que muestra la vista previa. */
  protected step(delta: 1 | -1): void {
    const list = this.list();
    const id = list.target(delta);
    if (id === undefined) return;
    if (id === list.filter().sel) list.focusRow(id);
    else this.choose(id, true);
  }

  /** Cambiar de ticket descarta la respuesta a medio escribir: si hay una, se pregunta antes. */
  protected choose(id: number, replaceUrl = false): void {
    const list = this.list();
    if (id === list.filter().sel) return;
    const change = () => {
      list.focusRow(id);
      list.select(id, replaceUrl);
    };
    const preview = this.preview();
    if (!preview?.hasDraft()) return change();
    // Al cerrar el diálogo, el navegador devuelve el foco a donde estaba: la caja.
    preview.focusReply();
    this.pending = change;
    this.discard().open();
  }
}
