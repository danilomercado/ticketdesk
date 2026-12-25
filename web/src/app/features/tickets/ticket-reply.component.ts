import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { LucideDynamicIcon, LucideSend, LucideTriangleAlert } from '@lucide/angular';
import { catchError, map, of, switchMap, tap } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/http/api-error';
import { nextStatuses } from '../../shared/ticket-meta';
import { ToastService } from '../../shared/toast.service';
import { TicketDetail } from './ticket.model';
import { TicketsService } from './tickets.service';

// Límite de CommentRequest, medido sobre el texto recortado.
const MAX_LENGTH = 2000;
const STATUS_FAILED = 'La respuesta se envió, pero no se pudo cambiar el estado.';

/** Caja de respuesta del detalle: al cliente o nota interna. */
@Component({
  selector: 'app-ticket-reply',
  imports: [LucideDynamicIcon, ReactiveFormsModule],
  templateUrl: './ticket-reply.component.html',
  styleUrl: './ticket-reply.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TicketReplyComponent {
  private readonly tickets = inject(TicketsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly toasts = inject(ToastService);
  private readonly role = inject(AuthService).role();
  private readonly field = viewChild<ElementRef<HTMLTextAreaElement>>('field');

  readonly ticket = input.required<TicketDetail>();
  /** Algo cambió (o ya había cambiado): el detalle se vuelve a pedir. */
  readonly changed = output<void>();

  protected readonly staff = this.role !== 'Cliente';
  protected readonly form = inject(NonNullableFormBuilder).group({ body: '' });
  private readonly text = toSignal(this.form.controls.body.valueChanges, { initialValue: '' });
  protected readonly internal = signal(false);
  /** Qué botón está enviando. */
  protected readonly sending = signal<'send' | 'wait' | null>(null);
  protected readonly failure = signal<string | null>(null);
  private readonly attempted = signal(false);

  protected readonly invalid = computed(() => {
    const { length } = this.text().trim();
    if (length > MAX_LENGTH) return `El mensaje puede tener hasta ${MAX_LENGTH} caracteres.`;
    return this.attempted() && !length ? 'Escribí un mensaje antes de enviar.' : null;
  });
  protected readonly written = computed(() => !!this.text().trim());
  /**
   * Hay texto que se puede perder. No lo es el que ya va en camino (si falla, se avisa aparte) ni
   * el de un ticket cerrado, que ya no se puede enviar.
   */
  readonly hasDraft = computed(
    () => !this.sending() && this.written() && this.ticket().status !== 'Cerrado',
  );
  protected readonly canWait = computed(() =>
    nextStatuses(this.ticket().status, this.role).includes('EnEspera'),
  );

  /** El atajo R. Un ticket cerrado no tiene caja. */
  focus(): void {
    this.field()?.nativeElement.focus();
  }

  protected setInternal(internal: boolean): void {
    // Con un envío en curso el modo no cambia.
    if (!this.sending()) this.internal.set(internal);
  }

  /** Con `wait` son dos pedidos: el comentario y, solo si entró, el pase a En espera. */
  protected send(wait = false): void {
    if (this.sending()) return;
    const body = this.form.controls.body.value.trim();
    if (!body || body.length > MAX_LENGTH) {
      this.attempted.set(true);
      this.field()?.nativeElement.focus();
      return;
    }
    const { id } = this.ticket();
    this.sending.set(wait ? 'wait' : 'send');
    this.failure.set(null);
    const isInternal = this.staff && this.internal();
    this.tickets
      .addComment(id, { body, isInternal })
      .pipe(
        // Ya se envió: el texto se va, aunque después falle el estado.
        tap(() => {
          this.form.reset();
          this.attempted.set(false);
          this.toasts.show(`${isInternal ? 'Nota guardada' : 'Respuesta enviada'} en #${id}`);
        }),
        switchMap(() =>
          wait
            ? this.tickets.changeStatus(id, 'EnEspera').pipe(
                map(() => null),
                catchError(() => of(STATUS_FAILED)),
              )
            : of(null),
        ),
      )
      .subscribe({
        next: (failure) => this.done(failure, `No se pudo cambiar el estado de #${id}.`, true),
        // Con estos códigos el ticket ya no es el que se ve.
        error: ({ status, message }: ApiError) => {
          const what = isInternal ? 'guardar la nota' : 'enviar la respuesta';
          this.done(message, `No se pudo ${what} en #${id}.`, [400, 404, 409].includes(status));
        },
      });
  }

  private done(failure: string | null, lost: string, reload: boolean): void {
    // Ya se pasó a otro ticket: acá no se toca nada; un fallo se avisa aparte.
    if (this.destroyRef.destroyed) {
      if (failure) this.toasts.showError(lost);
      return;
    }
    // El botón de "En espera" desaparece con el cambio: el foco pasa al texto.
    if (this.sending() === 'wait') this.field()?.nativeElement.focus();
    this.sending.set(null);
    this.failure.set(failure);
    if (reload) this.changed.emit();
  }

  protected readonly sendIcon = LucideSend;
  protected readonly alertIcon = LucideTriangleAlert;
}
