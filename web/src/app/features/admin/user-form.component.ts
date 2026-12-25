import {
  afterNextRender,
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  input,
  OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { LucideDynamicIcon, LucideTriangleAlert, LucideX } from '@lucide/angular';
import type { Role } from '../../core/auth/auth.model';
import { ApiError } from '../../core/http/api-error';
import { ConfirmDialogComponent } from '../../shared/confirm-dialog.component';
import { ROLE_LABELS } from '../../shared/role-labels';
import { ToastService } from '../../shared/toast.service';
import { UserItem, UsersService } from './users.service';

// En el orden de la pantalla: el primero inválido recibe el foco.
const FIELDS = ['name', 'email', 'password', 'role', 'company'] as const;
type Field = (typeof FIELDS)[number];

// Como el back: los límites se miden sobre el texto recortado.
const trimmedLength =
  (min: number, max: number): ValidatorFn =>
  ({ value }: AbstractControl<string>) => {
    const { length } = value.trim();
    if (length < min) return { short: true };
    return length > max ? { long: true } : null;
  };

// La misma expresión que UserRequest en UserDtos.cs.
const email: ValidatorFn = ({ value }: AbstractControl<string>) => {
  const text = value.trim();
  return text.length <= 254 && /^[^@\s]+@[^@\s]+$/.test(text) ? null : { email: true };
};

/** Panel de alta y edición de un usuario. Se crea de nuevo cada vez que se abre. */
@Component({
  selector: 'app-user-form',
  imports: [ConfirmDialogComponent, LucideDynamicIcon, ReactiveFormsModule],
  templateUrl: './user-form.component.html',
  styleUrl: './user-form.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserFormComponent implements OnInit {
  private readonly users = inject(UsersService);
  private readonly toasts = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('heading');
  private readonly alert = viewChild<ElementRef<HTMLElement>>('alert');

  /** null en el alta. */
  readonly user = input.required<UserItem | null>();
  /** El admin se está editando a sí mismo: no puede desactivarse ni quitarse el rol. */
  readonly self = input(false);
  readonly closed = output<void>();
  /** Guardado: el panel ya no hace falta. */
  readonly done = output<void>();

  protected readonly form = inject(NonNullableFormBuilder).group({
    name: ['', trimmedLength(2, 80)],
    email: ['', email],
    // Sin recortar: los espacios son parte de la contraseña.
    password: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(128)]],
    role: ['Cliente' as Role],
    company: ['', trimmedLength(1, 100)],
    isActive: [true],
  });
  readonly saving = signal(false);
  protected readonly failure = signal<string | null>(null);
  private initial = '';
  private destroyed = false;
  /** Lo que decía "Empresa" al deshabilitarse, para devolverlo si el rol vuelve a Cliente. */
  private company = '';

  constructor() {
    afterNextRender(() => this.focusTitle());
    // La alerta recibe el foco cuando ya está en la pantalla.
    afterRenderEffect(() => {
      if (this.failure()) this.alert()?.nativeElement.focus();
    });
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      // La contraseña no queda en memoria al cerrar.
      this.form.controls.password.reset();
    });
    this.form.controls.role.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((role) => this.syncCompany(role));
  }

  ngOnInit(): void {
    const user = this.user();
    const { password, role, isActive } = this.form.controls;
    if (user) {
      const { name, email, role, isActive } = user;
      this.form.patchValue({ name, email, role, isActive, company: user.company ?? '' });
      password.disable();
    }
    if (this.self()) {
      role.disable();
      isActive.disable();
    }
    this.syncCompany(role.value);
    this.initial = JSON.stringify(this.form.getRawValue());
  }

  // La empresa es solo de clientes: en otro rol se vacía, y al volver se recupera lo que decía.
  private syncCompany(role: Role): void {
    const { company } = this.form.controls;
    if (role === 'Cliente') {
      company.enable();
      if (!company.value) company.setValue(this.company);
    } else {
      if (company.enabled) this.company = company.value;
      company.setValue('');
      company.disable();
    }
  }

  /** Hay cambios sin guardar. */
  dirty(): boolean {
    return JSON.stringify(this.form.getRawValue()) !== this.initial;
  }

  focusTitle(): void {
    const title = this.heading().nativeElement;
    title.focus();
    // Hasta 1100 px el panel va debajo de la tabla: se lo trae a la vista.
    if (window.matchMedia?.('(max-width: 1100px)').matches) {
      this.host.nativeElement.scrollIntoView?.({ block: 'start' });
    }
  }

  protected error(name: Field): string | null {
    const { touched, errors } = this.form.controls[name];
    if (!touched || !errors) return null;
    if (errors['duplicate']) return 'Ya existe un usuario con ese email.';
    switch (name) {
      case 'name':
        return errors['long']
          ? 'El nombre puede tener hasta 80 caracteres.'
          : 'Escribí un nombre de al menos 2 caracteres.';
      case 'email':
        return 'Escribí un email válido.';
      case 'password':
        return 'La contraseña tiene que tener entre 10 y 128 caracteres.';
      case 'company':
        return errors['long']
          ? 'La empresa puede tener hasta 100 caracteres.'
          : 'Escribí la empresa del cliente.';
      default:
        return 'Elegí un rol.';
    }
  }

  protected submit(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.focusFirstInvalid();
      return;
    }
    const user = this.user();
    const { name, email, password, role, company, isActive } = this.form.getRawValue();
    const body = {
      name: name.trim(),
      email: email.trim(),
      role,
      ...(role === 'Cliente' && { company: company.trim() }),
    };
    const request = user
      ? this.users.update(user.id, { ...body, isActive })
      : this.users.create({ ...body, password });
    this.saving.set(true);
    this.failure.set(null);
    // Sin cortar al destruirse: aunque se haya ido, el aviso y la recarga tienen que llegar.
    request.subscribe({
      next: () => this.succeeded(user ? 'Cambios guardados' : 'Usuario creado'),
      error: (error: ApiError) => {
        if (!this.destroyed) this.rejected(error, role !== 'Admin' || !isActive);
      },
    });
  }

  private succeeded(message: string): void {
    this.toasts.show(message);
    this.form.controls.password.reset();
    if (!this.destroyed) this.done.emit();
  }

  // Los dos 409 llegan sin código que los distinga. El del último admin solo puede salir al quitarle
  // el rol o la actividad a un admin activo; cualquier otro 409 es el email repetido. En ese único
  // caso dudoso se muestra el mensaje de la API en la alerta, que sirve para los dos.
  private rejected(error: ApiError, takesAway: boolean): void {
    this.saving.set(false);
    const user = this.user();
    const mayBeLastAdmin = user?.role === 'Admin' && user.isActive && takesAway;
    const fields =
      error.status === 409 && !mayBeLastAdmin
        ? (['email'] as const)
        : FIELDS.filter((name) => error.fieldErrors[name]);
    const kind = error.status === 409 ? 'duplicate' : 'server';
    for (const name of fields) {
      this.form.controls[name].setErrors({ [kind]: true });
      this.form.controls[name].markAsTouched();
    }
    if (fields.length) {
      this.focusFirstInvalid();
    } else {
      this.failure.set(error.message);
    }
  }

  protected deactivate(): void {
    const user = this.user();
    if (!user || this.saving()) return;
    this.saving.set(true);
    this.failure.set(null);
    this.users.deactivate(user.id).subscribe({
      next: () => this.succeeded('Usuario desactivado'),
      // Acá el 409 solo puede ser el del último admin: va a la alerta.
      error: (error: ApiError) => {
        if (this.destroyed) return;
        this.saving.set(false);
        this.failure.set(error.message);
      },
    });
  }

  private focusFirstInvalid(): void {
    const name = FIELDS.find((field) => this.form.controls[field].invalid);
    this.host.nativeElement.querySelector<HTMLElement>(`#u-${name}`)?.focus();
  }

  protected readonly roles = Object.entries(ROLE_LABELS).map(([value, label]) => ({
    value,
    label,
  }));
  protected readonly alertIcon = LucideTriangleAlert;
  protected readonly closeIcon = LucideX;
}
