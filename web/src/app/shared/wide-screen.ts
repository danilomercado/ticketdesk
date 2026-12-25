import { InjectionToken, Signal, signal } from '@angular/core';

/** Desde 1101 px la bandeja muestra el ticket al costado (.inbox de design/app.css). */
export const WIDE_SCREEN = new InjectionToken<Signal<boolean>>('wideScreen', {
  providedIn: 'root',
  factory: () => {
    // Sin matchMedia (jsdom) se toma como angosta.
    const narrow = window.matchMedia?.('(max-width: 1100px)');
    const wide = signal(narrow ? !narrow.matches : false);
    narrow?.addEventListener('change', (event) => wide.set(!event.matches));
    return wide.asReadonly();
  },
});
