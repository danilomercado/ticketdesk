import { Injectable, signal } from '@angular/core';

/** Avisos de éxito. Los errores no pasan por acá: van en una alerta donde ocurrieron. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  // Un objeto nuevo por aviso: repetir el texto también vuelve a empezar la cuenta.
  readonly message = signal<{ text: string } | null>(null);

  show(text: string): void {
    this.message.set({ text });
  }

  close(): void {
    this.message.set(null);
  }
}
