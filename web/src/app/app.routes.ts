import { Routes } from '@angular/router';
import { ShellComponent } from './core/layout/shell.component';
import { LoginComponent } from './features/auth/login.component';
import { TicketListComponent } from './features/tickets/ticket-list.component';

// Provisorio hasta T5.1: las pantallas que faltan muestran el shell vacío para que ningún link dé error.
export const routes: Routes = [
  { path: 'login', component: LoginComponent },
  {
    path: '',
    component: ShellComponent,
    children: [
      { path: 'tickets', component: TicketListComponent },
      { path: '**', children: [] },
    ],
  },
];
