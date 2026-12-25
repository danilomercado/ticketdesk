import { TestBed } from '@angular/core/testing';
import { ShortcutsService } from './shortcuts.service';

describe('ShortcutsService', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const service = () => {
    TestBed.resetTestingModule();
    return TestBed.inject(ShortcutsService);
  };

  it('arrancan activados; apagarlos guarda solo "off" y prenderlos lo borra', () => {
    const first = service();
    expect(first.enabled()).toBe(true);
    first.toggle();
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem('ticketdesk.atajos')).toBe('off');

    const reloaded = service();
    expect(reloaded.enabled()).toBe(false);
    reloaded.toggle();
    expect(reloaded.enabled()).toBe(true);
    expect(localStorage.length).toBe(0);
  });

  it('otro valor guardado no los apaga', () => {
    localStorage.setItem('ticketdesk.atajos', 'no');
    expect(service().enabled()).toBe(true);
  });

  it('sin almacenamiento disponible no rompe y la elección vale igual', () => {
    const blocked = () => {
      throw new DOMException('bloqueado', 'SecurityError');
    };
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(blocked);
    }
    const shortcuts = service();
    expect(shortcuts.enabled()).toBe(true);
    shortcuts.toggle();
    expect(shortcuts.enabled()).toBe(false);
    shortcuts.toggle();
    expect(shortcuts.enabled()).toBe(true);
  });
});
