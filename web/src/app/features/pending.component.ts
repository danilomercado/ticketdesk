import { ChangeDetectionStrategy, Component } from '@angular/core';

// Provisorio: ocupa las rutas cuya pantalla todavía no existe (T5.3 a T7.x). Cada tarea reemplaza la
// suya, y la última borra este archivo.
@Component({
  selector: 'app-pending',
  template: '',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PendingComponent {}
