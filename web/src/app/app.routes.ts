import { Routes } from '@angular/router';
import { ShellComponent } from './core/layout/shell.component';

// Provisorio hasta T5.1: todas las URL muestran el shell para que ningún link dé error.
export const routes: Routes = [{ path: '**', component: ShellComponent }];
