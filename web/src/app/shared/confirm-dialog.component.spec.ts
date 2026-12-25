import { TestBed } from '@angular/core/testing';
import { ConfirmDialogComponent } from './confirm-dialog.component';
import { stubDialog } from './dialog.testing';

describe('ConfirmDialogComponent', () => {
  stubDialog();
  afterEach(() => document.body.replaceChildren());

  async function render() {
    const fixture = TestBed.createComponent(ConfirmDialogComponent);
    for (const [name, value] of [
      ['title', '¿Eliminar el ticket #12?'],
      ['text', 'No se puede deshacer.'],
      ['keepLabel', 'Conservar ticket'],
      ['confirmLabel', 'Eliminar ticket'],
    ]) {
      fixture.componentRef.setInput(name, value);
    }
    let confirmed = 0;
    fixture.componentInstance.confirmed.subscribe(() => confirmed++);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    await fixture.whenStable();
    const dialog = el.querySelector('dialog')!;
    const buttons = Array.from(el.querySelectorAll('button'));
    return { fixture, dialog, buttons, confirmed: () => confirmed };
  }

  it('abre como modal, nombrado y con el foco en lo que conserva', async () => {
    const { fixture, dialog, buttons } = await render();
    expect(dialog.open).toBe(false);
    fixture.componentInstance.open();
    expect(dialog.open).toBe(true);
    const named = (attr: string) =>
      document.getElementById(dialog.getAttribute(attr)!)!.textContent;
    expect(named('aria-labelledby')).toBe('¿Eliminar el ticket #12?');
    expect(named('aria-describedby')).toBe('No se puede deshacer.');
    expect(document.activeElement).toBe(buttons[0]);
  });

  it('conservar cierra sin confirmar; la otra opción confirma una vez', async () => {
    const { fixture, dialog, buttons, confirmed } = await render();
    fixture.componentInstance.open();
    buttons[0].click();
    expect(dialog.open).toBe(false);
    expect(confirmed()).toBe(0);
    fixture.componentInstance.open();
    buttons[1].click();
    expect(dialog.open).toBe(false);
    expect(confirmed()).toBe(1);
  });
});
