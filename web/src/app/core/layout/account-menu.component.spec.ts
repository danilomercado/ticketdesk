import { TestBed } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { AccountMenuComponent } from './account-menu.component';

@Component({
  imports: [AccountMenuComponent],
  template: `
    <app-account-menu
      name="Ana Paz"
      initials="AP"
      roleLabel="Técnico"
      [leaving]="leaving()"
      (leave)="left = left + 1"
    >
      <a href="#vista">Vista</a>
    </app-account-menu>
    <button id="afuera" type="button">Afuera</button>
  `,
})
class Host {
  readonly leaving = signal(false);
  left = 0;
}

describe('AccountMenuComponent', () => {
  let el: HTMLElement;

  async function render() {
    const fixture = TestBed.createComponent(Host);
    el = fixture.nativeElement as HTMLElement;
    // En el documento: el foco y los listeners de document lo necesitan.
    document.body.appendChild(el);
    await fixture.whenStable();
    const get = <T extends HTMLElement>(selector: string) => el.querySelector<T>(selector)!;
    const trigger = get<HTMLButtonElement>('.trigger');
    const panel = get('.panel');
    const open = async () => {
      trigger.focus();
      trigger.click();
      await fixture.whenStable();
    };
    return { fixture, get, trigger, panel, open };
  }

  afterEach(() => el.remove());

  const escape = () =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );

  it('tiene nombre accesible y enlaza el botón con el panel cerrado', async () => {
    const { trigger, panel } = await render();
    expect(trigger.getAttribute('aria-label')).toBe('Cuenta de Ana Paz');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.hidden).toBe(true);
    expect(el.querySelector('[role="menu"]')).toBeNull();
  });

  it('abre con el botón y muestra nombre, rol y lo proyectado', async () => {
    const { trigger, panel, open } = await render();
    await open();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(panel.hidden).toBe(false);
    expect(panel.textContent).toContain('Ana Paz');
    expect(panel.textContent).toContain('Técnico');
    expect(panel.querySelector('a')!.textContent).toBe('Vista');
  });

  it('Escape cierra y devuelve el foco al botón', async () => {
    const { fixture, get, trigger, panel, open } = await render();
    await open();
    get('a').focus();
    escape();
    await fixture.whenStable();
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it('se cierra con un clic afuera y al perder el foco', async () => {
    const { fixture, get, panel, open } = await render();
    await open();
    get('#afuera').click();
    await fixture.whenStable();
    expect(panel.hidden).toBe(true);

    await open();
    get('#afuera').focus();
    await fixture.whenStable();
    expect(panel.hidden).toBe(true);
  });

  it('sigue abierto con el foco o el clic adentro', async () => {
    const { fixture, get, panel, open } = await render();
    await open();
    get('a').focus();
    get('.who').click();
    await fixture.whenStable();
    expect(panel.hidden).toBe(false);
  });

  it('elegir un link lo cierra', async () => {
    const { fixture, get, trigger, panel, open } = await render();
    await open();
    get('a').click();
    await fixture.whenStable();
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
  });

  it('"Salir" emite y queda deshabilitado mientras sale', async () => {
    const { fixture, get, open } = await render();
    await open();
    const button = get<HTMLButtonElement>('.panel > .btn');
    button.click();
    expect(fixture.componentInstance.left).toBe(1);

    fixture.componentInstance.leaving.set(true);
    await fixture.whenStable();
    expect(button.disabled).toBe(true);
    button.click();
    expect(fixture.componentInstance.left).toBe(1);
  });

  it('se cierra si la salida termina sin haber salido, y se puede volver a abrir', async () => {
    const { fixture, panel, open } = await render();
    await open();
    fixture.componentInstance.leaving.set(true);
    await fixture.whenStable();
    expect(panel.hidden).toBe(false);

    fixture.componentInstance.leaving.set(false);
    await fixture.whenStable();
    expect(panel.hidden).toBe(true);

    await open();
    expect(panel.hidden).toBe(false);
  });
});
