import { inject } from '@angular/core';
import { CanMatchFn, Routes } from '@angular/router';
import { AuthService } from './core/auth/auth.service';
import { homeUrl } from './core/auth/home-url';
import { authGuard, guestGuard } from './core/guards/auth.guard';
import { roleGuard } from './core/guards/role.guard';
import { ShellComponent } from './core/layout/shell.component';
import { LoginComponent } from './features/auth/login.component';
import { LoadErrorComponent } from './features/load-error.component';
import { inboxTexts, isId } from './shared/ticket-views';

// Con un id que no sea un entero positivo, la ruta no coincide y cae en el 404.
const ticketId: CanMatchFn = (_route, segments) => isId(segments[1]?.path);

const pending = () => import('./features/pending.component').then((m) => m.PendingComponent);

const ticketForm = () =>
  import('./features/tickets/ticket-form.component').then((m) => m.TicketFormComponent);

const adminOnly = { canActivate: [roleGuard], data: { role: 'Admin' } };

export const routes: Routes = [
  {
    path: 'login',
    component: LoginComponent,
    title: 'Ingresar · TicketDesk',
    canActivate: [guestGuard],
  },
  // Fuera del shell y sin carga perezosa.
  {
    path: 'error-de-carga',
    component: LoadErrorComponent,
    title: 'Error de carga · TicketDesk',
  },
  {
    path: '',
    component: ShellComponent,
    canActivate: [authGuard],
    canActivateChild: [authGuard],
    children: [
      {
        path: '',
        pathMatch: 'full',
        // Las redirecciones corren antes que los guards: "/" sin sesión va al login sin returnUrl.
        redirectTo: () => {
          const role = inject(AuthService).role();
          return role ? homeUrl(role) : '/login';
        },
      },
      {
        path: 'tickets',
        title: () => `${inboxTexts(inject(AuthService).role()).name} · TicketDesk`,
        loadComponent: () =>
          import('./features/tickets/ticket-list.component').then((m) => m.TicketListComponent),
      },
      {
        path: 'tickets/nuevo',
        title: 'Nuevo ticket · TicketDesk',
        loadComponent: ticketForm,
        // El formulario recibe "id" como input: un ?id= en la URL no puede volverlo una edición.
        data: { id: undefined },
      },
      {
        path: 'tickets/:id',
        title: 'Ticket · TicketDesk',
        canMatch: [ticketId],
        loadComponent: () =>
          import('./features/tickets/ticket-detail.component').then((m) => m.TicketDetailComponent),
      },
      {
        path: 'tickets/:id/editar',
        title: 'Editar ticket · TicketDesk',
        canMatch: [ticketId],
        loadComponent: ticketForm,
      },
      {
        path: 'admin/tablero',
        title: 'Tablero · TicketDesk',
        loadComponent: () =>
          import('./features/admin/dashboard.component').then((m) => m.DashboardComponent),
        ...adminOnly,
      },
      {
        path: 'admin/usuarios',
        title: 'Usuarios · TicketDesk',
        loadComponent: pending,
        ...adminOnly,
      },
      {
        path: '**',
        title: 'Página no encontrada · TicketDesk',
        loadComponent: () =>
          import('./features/not-found.component').then((m) => m.NotFoundComponent),
      },
    ],
  },
];
