import { TestBed } from '@angular/core/testing';
import { ToastComponent } from './toast.component';
import { ToastService } from './toast.service';

describe('ToastComponent', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  function render() {
    const fixture = TestBed.createComponent(ToastComponent);
    const toasts = TestBed.inject(ToastService);
    const el = fixture.nativeElement as HTMLElement;
    const main = document.body.appendChild(document.createElement('main'));
    main.id = 'main';
    main.tabIndex = -1;
    document.body.appendChild(el);
    fixture.detectChanges();
    const pass = (ms: number) => {
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    };
    const show = (text = 'Ticket #12 creado') => {
      toasts.show(text);
      fixture.detectChanges();
    };
    const toast = () => el.querySelector<HTMLElement>('.toast');
    const fire = (type: string) => {
      toast()!.dispatchEvent(new Event(type, { bubbles: true }));
      fixture.detectChanges();
    };
    return { el, main, pass, show, toast, fire, fixture };
  }

  it('la región de estado está desde antes; el aviso dura unos 5 s', () => {
    const { el, show, pass, toast } = render();
    expect(el.querySelector('[role="status"]')).not.toBeNull();
    expect(toast()).toBeNull();
    show();
    expect(el.querySelector('[role="status"]')!.textContent!.trim()).toBe('Ticket #12 creado');
    pass(4900);
    expect(toast()).not.toBeNull();
    pass(200);
    expect(toast()).toBeNull();
  });

  for (const [name, enter, leave] of [
    ['el mouse', 'mouseenter', 'mouseleave'],
    ['el foco', 'focusin', 'focusout'],
  ]) {
    it(`no se va mientras tenga ${name}`, () => {
      const { show, pass, toast, fire } = render();
      show();
      fire(enter);
      pass(20000);
      expect(toast()).not.toBeNull();
      fire(leave);
      pass(5000);
      expect(toast()).toBeNull();
    });
  }

  const closeButton = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('button')!;
  const field = () => document.body.appendChild(document.createElement('textarea'));

  it('al cerrarlo con el teclado el foco vuelve a donde estaba; el siguiente se va solo', () => {
    const { el, show, pass, toast, fire, fixture } = render();
    const previous = field();
    previous.focus();
    show();
    fire('mouseenter');
    const button = closeButton(el);
    expect(button.getAttribute('aria-label')).toBe('Cerrar aviso');
    button.focus();
    button.click();
    fixture.detectChanges();
    expect(toast()).toBeNull();
    expect(document.activeElement).toBe(previous);
    show('Cambios guardados');
    pass(5000);
    expect(toast()).toBeNull();
  });

  it('si el elemento anterior ya no está, el foco va al contenido', () => {
    const { el, main, show, fixture } = render();
    const previous = field();
    previous.focus();
    show();
    closeButton(el).focus();
    previous.remove();
    closeButton(el).click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(main);
  });

  it('cerrarlo con el mouse mientras se escribe no mueve el foco', () => {
    const { el, show, toast, fixture } = render();
    const writing = field();
    writing.focus();
    show();
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    closeButton(el).dispatchEvent(down);
    // Sin esto el navegador le daría el foco al botón.
    expect(down.defaultPrevented).toBe(true);
    closeButton(el).click();
    fixture.detectChanges();
    expect(toast()).toBeNull();
    expect(document.activeElement).toBe(writing);
  });

  it('dos avisos iguales seguidos cambian el nodo, para que se anuncien', () => {
    const { el, show, toast } = render();
    show('Nota guardada en #12');
    const first = el.querySelector('.toast span');
    const box = toast();
    show('Nota guardada en #12');
    expect(el.querySelector('.toast span')).not.toBe(first);
    expect(el.querySelectorAll('.toast span')).toHaveLength(1);
    // El resto queda: el botón no pierde el foco.
    expect(toast()).toBe(box);
  });

  it('los de error se anuncian, no se van solos y se cierran a mano de a uno', () => {
    const { el, pass, show, fixture } = render();
    const toasts = TestBed.inject(ToastService);
    const errors = () => Array.from(el.querySelectorAll('[role="alert"] .toast span'));
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    toasts.showError('No se pudo enviar la respuesta en #12.');
    toasts.showError('No se pudo cambiar el estado de #13.');
    fixture.detectChanges();
    show('Ticket #14 creado');
    pass(20000);
    expect(errors().map((e) => e.textContent)).toEqual([
      'No se pudo enviar la respuesta en #12.',
      'No se pudo cambiar el estado de #13.',
    ]);
    expect(el.querySelector('[role="status"] .toast')).toBeNull();
    closeButton(el).click();
    fixture.detectChanges();
    expect(errors().map((e) => e.textContent)).toEqual(['No se pudo cambiar el estado de #13.']);
  });
});
