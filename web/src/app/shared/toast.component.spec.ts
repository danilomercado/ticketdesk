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

  it('se puede cerrar; el foco vuelve al contenido y el siguiente se va solo', () => {
    const { el, main, show, pass, toast, fire, fixture } = render();
    show();
    fire('mouseenter');
    const button = el.querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBe('Cerrar aviso');
    button.click();
    fixture.detectChanges();
    expect(toast()).toBeNull();
    expect(document.activeElement).toBe(main);
    show('Cambios guardados');
    pass(5000);
    expect(toast()).toBeNull();
  });
});
