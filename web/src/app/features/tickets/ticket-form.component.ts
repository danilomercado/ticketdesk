import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  LucideDynamicIcon,
  LucideRotateCw,
  LucideSearchX,
  LucideTriangleAlert,
} from '@lucide/angular';
import { catchError, combineLatest, forkJoin, map, of, startWith, Subject, switchMap } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError, toApiError } from '../../core/http/api-error';
import { TICKET_PRIORITY, TicketPriority } from '../../shared/ticket-meta';
import { inboxTexts } from '../../shared/ticket-views';
import { ToastService } from '../../shared/toast.service';
import { AssignableUser, SystemItem, TicketDetail } from './ticket.model';
import { TicketsService } from './tickets.service';

interface FormData {
  /** null en el alta. */
  ticket: TicketDetail | null;
  systems: SystemItem[];
  assignees: AssignableUser[];
}

type FormPageState =
  | { status: 'loading' | 'missing' | 'locked' }
  | { status: 'error'; message: string }
  | ({ status: 'ready' } & FormData);

const LOADING: FormPageState = { status: 'loading' };

// En el orden de la pantalla: el primero inválido recibe el foco.
const FIELDS = ['title', 'systemId', 'assignedToId', 'priority', 'description'] as const;
type Field = (typeof FIELDS)[number];

// Para lo que rechaza la API: sus mensajes de validación vienen en inglés.
const SERVER_ERRORS: Record<Field, string> = {
  title: 'El título tiene que tener entre 8 y 120 caracteres.',
  systemId: 'El sistema no existe o está inactivo.',
  assignedToId: 'El asignado tiene que ser un técnico o admin activo.',
  priority: 'Elegí una prioridad.',
  description: 'La descripción tiene que tener entre 20 y 4000 caracteres.',
};

// Como el back: los límites se miden sobre el texto recortado.
const trimmedLength =
  (min: number, max: number): ValidatorFn =>
  ({ value }: AbstractControl<string>) => {
    const { length } = value.trim();
    if (length < min) return { short: true };
    return length > max ? { long: true } : null;
  };

// El sistema o el asignado que el ticket ya tiene puede estar inactivo y no venir en la lista.
const including = <T extends { id: number }>(list: T[], current: T | null): T[] =>
  !current || list.some((item) => item.id === current.id) ? list : [...list, current];

const PRIORITY_HINTS: Record<TicketPriority, string> = {
  Baja: 'Molesta, hay alternativa',
  Media: 'Retrasa el trabajo',
  Alta: 'Frena a un área',
  Critica: 'Frena la operación',
};

@Component({
  selector: 'app-ticket-form',
  imports: [LucideDynamicIcon, ReactiveFormsModule, RouterLink],
  templateUrl: './ticket-form.component.html',
  styleUrl: './ticket-form.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketFormComponent {
  private readonly tickets = inject(TicketsService);
  private readonly router = inject(Router);
  private readonly toasts = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly retries = new Subject<void>();
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('heading');
  private readonly alert = viewChild<ElementRef<HTMLElement>>('alert');
  private readonly role = inject(AuthService).role();

  /** El ticket a editar; sin él, es un alta. De la ruta llega como texto. */
  readonly id = input(undefined, {
    transform: (value: string | number | undefined) =>
      value === undefined ? undefined : Number(value),
  });
  protected readonly editing = computed(() => this.id() !== undefined);
  protected readonly back = computed(() => {
    const id = this.id();
    return id === undefined ? ['/tickets'] : ['/tickets', id];
  });

  protected readonly staff = this.role !== 'Cliente';
  protected readonly inbox = inboxTexts(this.role);
  protected readonly form = inject(NonNullableFormBuilder).group({
    title: ['', trimmedLength(8, 120)],
    systemId: [null as number | null, Validators.required],
    assignedToId: [null as number | null],
    priority: ['Media' as TicketPriority],
    description: ['', trimmedLength(20, 4000)],
  });
  protected readonly saving = signal(false);
  protected readonly failure = signal<ApiError | null>(null);

  protected readonly state = toSignal(
    combineLatest([toObservable(this.id), this.retries.pipe(startWith(undefined))]).pipe(
      switchMap(([id]) =>
        forkJoin({
          ticket: id === undefined ? of(null) : this.tickets.get(id),
          systems: this.tickets.systems(),
          // Un Cliente no asigna: ni siquiera se piden.
          assignees: this.staff ? this.tickets.assignees() : of([]),
        }).pipe(
          map((data) => this.loaded(data)),
          catchError((error: unknown) => {
            const { status, message } = toApiError(error);
            return of<FormPageState>(
              status === 404 && id !== undefined
                ? { status: 'missing' }
                : { status: 'error', message },
            );
          }),
          startWith(LOADING),
        ),
      ),
    ),
    { initialValue: LOADING },
  );

  constructor() {
    // La alerta recibe el foco cuando ya está en la pantalla.
    afterRenderEffect(() => {
      if (this.failure()) this.alert()?.nativeElement.focus();
    });
  }

  // Cada carga deja el formulario como la primera vez: vacío o con lo que tiene el ticket.
  private loaded(data: FormData): FormPageState {
    this.saving.set(false);
    this.failure.set(null);
    this.form.reset();
    const { ticket } = data;
    if (!ticket) return { status: 'ready', ...data };
    if (!this.staff && ticket.status !== 'Abierto') return { status: 'locked' };
    const { title, description, priority, systemId, systemCode, systemName } = ticket;
    const { assignedToId, assignedToName } = ticket;
    this.form.patchValue({ title, description, priority, systemId, assignedToId });
    return {
      status: 'ready',
      ticket,
      systems: including(data.systems, { id: systemId, code: systemCode, name: systemName }),
      assignees: including(
        data.assignees,
        assignedToId === null ? null : { id: assignedToId, name: assignedToName! },
      ),
    };
  }

  protected error(name: Field): string | null {
    const { touched, errors } = this.form.controls[name];
    if (!touched || !errors) return null;
    if (errors['server']) return SERVER_ERRORS[name];
    if (name === 'title') {
      return errors['long']
        ? 'El título puede tener hasta 120 caracteres.'
        : 'Escribí un título de al menos 8 caracteres.';
    }
    if (name === 'description') {
      return errors['long']
        ? 'La descripción puede tener hasta 4000 caracteres.'
        : 'Contá el problema en al menos 20 caracteres.';
    }
    return 'Elegí el sistema afectado.';
  }

  protected submit(): void {
    const current = this.state();
    if (current.status !== 'ready' || this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.focusFirstInvalid();
      return;
    }
    this.saving.set(true);
    this.failure.set(null);
    const { title, description, priority, systemId, assignedToId } = this.form.getRawValue();
    const body = {
      title: title.trim(),
      description: description.trim(),
      priority,
      systemId: systemId!,
      ...(this.staff && { assignedToId }),
    };
    const { ticket } = current;
    const request = ticket
      ? this.tickets.update(ticket.id, { ...body, rowVersion: ticket.rowVersion })
      : this.tickets.create(body);
    // Si se fue de la pantalla o ya es otro ticket, la respuesta no lo mueve.
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: ({ id }) => {
        this.toasts.show(ticket ? 'Cambios guardados' : `Ticket #${id} creado`);
        if (current !== this.state()) return;
        // Reemplaza el formulario en el historial: "Atrás" no vuelve a él para mandarlo otra vez.
        void this.router.navigate(['/tickets', id], {
          queryParamsHandling: 'preserve',
          replaceUrl: true,
        });
      },
      error: (error: ApiError) => {
        if (current === this.state()) this.rejected(error);
      },
    });
  }

  // Lo escrito no se toca: cada error va a su campo, y lo que no tiene campo, a la alerta.
  private rejected(error: ApiError): void {
    this.saving.set(false);
    const fields = FIELDS.filter((name) => error.fieldErrors[name]);
    for (const name of fields) {
      this.form.controls[name].setErrors({ server: true });
      this.form.controls[name].markAsTouched();
    }
    if (fields.length && fields.length === Object.keys(error.fieldErrors).length) {
      this.focusFirstInvalid();
    } else {
      this.failure.set(error);
    }
  }

  private focusFirstInvalid(): void {
    const name = FIELDS.find((field) => this.form.controls[field].invalid);
    this.host.nativeElement.querySelector<HTMLElement>(`#f-${name}`)?.focus();
  }

  /** Vuelve a pedir todo. Tras un 409, recién esto reemplaza lo escrito. */
  protected retry(): void {
    // El botón desaparece: el foco no puede quedar en el aire.
    this.heading().nativeElement.focus();
    this.retries.next();
  }

  protected readonly priorities = (Object.keys(TICKET_PRIORITY) as TicketPriority[]).map(
    (value) => ({ value, label: TICKET_PRIORITY[value].label, hint: PRIORITY_HINTS[value] }),
  );
  protected readonly alertIcon = LucideTriangleAlert;
  protected readonly retryIcon = LucideRotateCw;
  protected readonly missingIcon = LucideSearchX;
}
