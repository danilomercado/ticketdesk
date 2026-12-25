import { CanMatchFn, Routes } from '@angular/router';
import { ShellComponent } from './core/layout/shell.component';
import { LoginComponent } from './features/auth/login.component';
import { isId } from './shared/ticket-views';

// Con un id que no sea un entero positivo, la ruta no coincide y cae en el 404.
const ticketId: CanMatchFn = (_route, segments) => isId(segments[1]?.path);

const pending = () => import('./features/pending.component').then((m) => m.PendingComponent);

export const routes: Routes = [
  { path: 'login', component: LoginComponent, title: 'Ingresar · TicketDesk' },
  {
    path: '',
    component: ShellComponent,
    children: [
      {
        path: 'tickets',
        title: 'Bandeja · TicketDesk',
        loadComponent: () =>
          import('./features/tickets/ticket-list.component').then((m) => m.TicketListComponent),
      },
      { path: 'tickets/nuevo', title: 'Nuevo ticket · TicketDesk', loadComponent: pending },
      {
        path: 'tickets/:id',
        title: 'Ticket · TicketDesk',
        canMatch: [ticketId],
        loadComponent: pending,
      },
      {
        path: 'tickets/:id/editar',
        title: 'Editar ticket · TicketDesk',
        canMatch: [ticketId],
        loadComponent: pending,
      },
      { path: 'admin/tablero', title: 'Tablero · TicketDesk', loadComponent: pending },
      { path: 'admin/usuarios', title: 'Usuarios · TicketDesk', loadComponent: pending },
      {
        path: '**',
        title: 'Página no encontrada · TicketDesk',
        loadComponent: () =>
          import('./features/not-found.component').then((m) => m.NotFoundComponent),
      },
    ],
  },
];
