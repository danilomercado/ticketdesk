import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  viewChild,
} from '@angular/core';

let nextId = 0;

/** Confirmación modal (design/estados.html). El foco arranca en la opción que no cambia nada. */
@Component({
  selector: 'app-confirm-dialog',
  template: `
    <dialog
      #dialog
      class="dialog"
      [attr.aria-labelledby]="id"
      [attr.aria-describedby]="id + '-text'"
    >
      <div class="body">
        <h2 [id]="id">{{ title() }}</h2>
        <p [id]="id + '-text'">{{ text() }}</p>
      </div>
      <div class="foot">
        <button #keep class="btn" type="button" (click)="dialog.close()">{{ keepLabel() }}</button>
        <button
          class="btn btn-danger-solid"
          type="button"
          (click)="dialog.close(); confirmed.emit()"
        >
          {{ confirmLabel() }}
        </button>
      </div>
    </dialog>
  `,
  // Sin caja propia: cerrado no suma un hueco donde se lo declara.
  styles: ':host { display: contents; }',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmDialogComponent {
  readonly title = input.required<string>();
  readonly text = input.required<string>();
  readonly keepLabel = input.required<string>();
  readonly confirmLabel = input.required<string>();
  readonly confirmed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly keep = viewChild.required<ElementRef<HTMLButtonElement>>('keep');
  protected readonly id = `confirm-${nextId++}`;

  /** Al cerrarse, el navegador devuelve el foco a donde estaba. */
  open(): void {
    this.dialog().nativeElement.showModal();
    this.keep().nativeElement.focus();
  }
}
