import { Injectable, signal } from '@angular/core';

/** Solo una preferencia de la interfaz: nada de la sesión ni de la persona. */
const KEY = 'ticketdesk.atajos';

/**
 * Atajos de una letra, activados por defecto. WCAG 2.1.4 pide que se puedan apagar. Si el
 * almacenamiento no está disponible, la elección vale hasta recargar.
 */
@Injectable({ providedIn: 'root' })
export class ShortcutsService {
  readonly enabled = signal(read() !== 'off');

  toggle(): void {
    const enabled = !this.enabled();
    this.enabled.set(enabled);
    try {
      if (enabled) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, 'off');
    } catch {
      // Modo privado o almacenamiento bloqueado: no se guarda.
    }
  }
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
