import { Injectable, signal } from '@angular/core';

/**
 * Avisos que sobreviven a los cambios de pantalla: de éxito, y de envíos que fallaron cuando su
 * ticket ya no estaba a la vista. El resto de los errores va en una alerta donde ocurrieron.
 */
@Injectable({ providedIn: 'root' })
export class ToastService {
  // Un objeto nuevo por aviso: repetir el texto también vuelve a empezar la cuenta.
  readonly message = signal<{ text: string } | null>(null);
  /** No se van solos: uno por cada envío perdido. */
  readonly errors = signal<{ text: string }[]>([]);

  show(text: string): void {
    this.message.set({ text });
  }

  showError(text: string): void {
    this.errors.update((errors) => [...errors, { text }]);
  }

  close(): void {
    this.message.set(null);
  }

  dismiss(error: { text: string }): void {
    this.errors.update((errors) => errors.filter((other) => other !== error));
  }
}
