import { TestBed } from '@angular/core/testing';
import { OptionMenuComponent } from './option-menu.component';

const OPTIONS = [
  { value: 'a', label: 'Uno', color: 'red' },
  { value: 'b', label: 'Dos', initials: 'DS' },
  { value: 'c', label: 'Tres' },
];

describe('OptionMenuComponent', () => {
  afterEach(() => document.body.replaceChildren());

  async function render(options = OPTIONS, selected = 'b') {
    const fixture = TestBed.createComponent<OptionMenuComponent<string>>(OptionMenuComponent);
    const set = async (name: string, value: unknown) => {
      fixture.componentRef.setInput(name, value);
      await fixture.whenStable();
    };
    fixture.componentRef.setInput('options', options);
    fixture.componentRef.setInput('selected', selected);
    fixture.componentRef.setInput('name', 'Estado');
    fixture.componentRef.setInput('label', 'Estado: Dos');
    const picked: string[] = [];
    let opened = 0;
    fixture.componentInstance.picked.subscribe((value) => picked.push(value));
    fixture.componentInstance.opened.subscribe(() => opened++);
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    await fixture.whenStable();
    const trigger = el.querySelector<HTMLButtonElement>('button')!;
    const items = () => Array.from(el.querySelectorAll<HTMLElement>('[role="option"]'));
    const click = async (node: HTMLElement) => {
      node.click();
      await fixture.whenStable();
    };
    const key = async (name: string) => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
      document.activeElement!.dispatchEvent(event);
      await fixture.whenStable();
      return event;
    };
    const focused = () => document.activeElement?.textContent?.trim();
    const open = () => trigger.getAttribute('aria-expanded') === 'true';
    return {
      fixture,
      el,
      set,
      trigger,
      items,
      click,
      key,
      focused,
      open,
      picked,
      opened: () => opened,
    };
  }

  it('abre con el foco en la opción actual y la marca', async () => {
    const view = await render();
    expect(view.trigger.getAttribute('aria-haspopup')).toBe('listbox');
    expect(view.open()).toBe(false);
    expect(view.items()).toHaveLength(0);
    await view.click(view.trigger);
    expect(view.open()).toBe(true);
    expect(view.opened()).toBe(1);
    expect(view.focused()).toBe('DS Dos');
    expect(view.items().map((i) => i.getAttribute('aria-selected'))).toEqual([
      'false',
      'true',
      'false',
    ]);
  });

  it('flechas, Inicio y Fin mueven el foco sin elegir', async () => {
    const view = await render();
    await view.click(view.trigger);
    for (const [name, expected] of [
      ['ArrowDown', 'Tres'],
      ['ArrowDown', 'Tres'],
      ['Home', 'Uno'],
      ['ArrowUp', 'Uno'],
      ['End', 'Tres'],
    ]) {
      expect((await view.key(name)).defaultPrevented).toBe(true);
      expect(view.focused()).toBe(expected);
    }
    expect(view.picked).toEqual([]);
  });

  it('Enter elige, cierra y devuelve el foco al botón', async () => {
    const view = await render();
    await view.click(view.trigger);
    await view.key('End');
    await view.key('Enter');
    expect(view.picked).toEqual(['c']);
    expect(view.open()).toBe(false);
    expect(document.activeElement).toBe(view.trigger);
  });

  it('elegir lo que ya estaba no avisa nada', async () => {
    const view = await render();
    await view.click(view.trigger);
    await view.click(view.items()[1]);
    expect(view.picked).toEqual([]);
    expect(view.open()).toBe(false);
  });

  it('Escape cierra sin elegir y devuelve el foco; no llega más arriba', async () => {
    const view = await render();
    let escaped = false;
    document.body.addEventListener('keydown', () => (escaped = true), { once: true });
    await view.click(view.trigger);
    await view.key('Escape');
    expect(view.open()).toBe(false);
    expect(document.activeElement).toBe(view.trigger);
    expect(view.picked).toEqual([]);
    expect(escaped).toBe(false);
  });

  it('un clic afuera y salir con el foco la cierran', async () => {
    const view = await render();
    const outside = document.body.appendChild(document.createElement('button'));
    await view.click(view.trigger);
    await view.click(outside);
    expect(view.open()).toBe(false);
    await view.click(view.trigger);
    outside.focus();
    await view.fixture.whenStable();
    expect(view.open()).toBe(false);
  });

  it('deshabilitado no abre, pero conserva el foco', async () => {
    const view = await render();
    view.trigger.focus();
    await view.set('disabled', true);
    await view.click(view.trigger);
    view.fixture.componentInstance.show();
    expect(view.open()).toBe(false);
    expect(view.trigger.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(view.trigger);
  });

  it('las opciones que llegan después reciben el foco; un fallo ofrece reintentar', async () => {
    const view = await render([], 'b');
    await view.set('loading', true);
    view.trigger.focus();
    await view.click(view.trigger);
    expect(view.el.querySelector('[role="status"]')?.textContent).toBe('Cargando…');
    await view.set('loading', false);
    await view.set('failed', true);
    const retry = view.el.querySelector<HTMLElement>('.popup button')!;
    retry.focus();
    await view.click(retry);
    expect(view.opened()).toBe(2);
    // "Reintentar" se va con el nuevo pedido: el foco queda en el botón y Escape sigue cerrando.
    expect(document.activeElement).toBe(view.trigger);
    expect(view.open()).toBe(true);
    await view.key('Escape');
    expect(view.open()).toBe(false);
    await view.click(view.trigger);
    await view.set('failed', false);
    await view.set('options', OPTIONS);
    expect(view.focused()).toBe('DS Dos');
  });
});
