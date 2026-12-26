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
  FormControl,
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

const PASSWORD_RULES = [Validators.required, Validators.minLength(10), Validators.maxLength(128)];
const PASSWORD_ERROR = 'La contraseña tiene que tener entre 10 y 128 caracteres.';
const UNSAVED_PASSWORD = 'Restablecé la contraseña o borrala antes de guardar.';
const SAVE_FAILED = 'No pudimos guardar el usuario';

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
  private readonly newPasswordInput = viewChild<ElementRef<HTMLInputElement>>('newPasswordInput');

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
    password: ['', PASSWORD_RULES],
    role: ['Cliente' as Role],
    company: ['', trimmedLength(1, 100)],
    isActive: [true],
  });
  /** Contraseña de otro usuario: va fuera del grupo, así nunca viaja al guardar. */
  protected readonly newPassword = new FormControl('', {
    nonNullable: true,
    validators: PASSWORD_RULES,
  });
  /** Hay un pedido en curso. */
  readonly saving = signal(false);
  /** El pedido en curso es el de la contraseña: el botón de guardar no muestra "Guardando…". */
  protected readonly resetting = signal(false);
  protected readonly failure = signal<{ title: string; message: string } | null>(null);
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
      // Las contraseñas no quedan en memoria al cerrar.
      this.form.controls.password.reset();
      this.newPassword.reset();
    });
    this.form.controls.role.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((role) => this.syncCompany(role));
    // Es opcional: al borrarla no queda marcada.
    this.newPassword.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      if (!value) this.newPassword.markAsUntouched();
    });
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
    return (
      JSON.stringify(this.form.getRawValue()) !== this.initial || this.newPassword.value !== ''
    );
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
        return PASSWORD_ERROR;
      case 'company':
        return errors['long']
          ? 'La empresa puede tener hasta 100 caracteres.'
          : 'Escribí la empresa del cliente.';
      default:
        return 'Elegí un rol.';
    }
  }

  protected newPasswordError(): string | null {
    const { touched, invalid } = this.newPassword;
    if (!touched || !invalid) return null;
    return this.newPassword.hasError('unsaved') ? UNSAVED_PASSWORD : PASSWORD_ERROR;
  }

  protected submit(): void {
    if (this.saving()) return;
    // Guardar no manda la contraseña nueva: si hay algo escrito, no se descarta sin avisar.
    const unsaved = this.newPassword.value !== '';
    if (unsaved) {
      this.newPassword.setErrors({ unsaved: true });
      this.newPassword.markAsTouched();
    } else {
      // El clic en guardar le saca el foco y la marcaría como tocada.
      this.newPassword.markAsUntouched();
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.focusFirstInvalid();
      return;
    }
    if (unsaved) {
      this.newPasswordInput()?.nativeElement.focus();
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
        if (!this.destroyed) this.rejected(error);
      },
    });
  }

  private succeeded(message: string): void {
    this.toasts.show(message);
    this.form.controls.password.reset();
    if (!this.destroyed) this.done.emit();
  }

  private rejected(error: ApiError): void {
    this.saving.set(false);
    // Un 409 sin ese código (último admin u otro) no es de ningún campo: va a la alerta.
    const duplicate = error.code === 'duplicate_email';
    const fields = duplicate
      ? (['email'] as const)
      : FIELDS.filter((name) => error.fieldErrors[name]);
    const kind = duplicate ? 'duplicate' : 'server';
    for (const name of fields) {
      this.form.controls[name].setErrors({ [kind]: true });
      this.form.controls[name].markAsTouched();
    }
    if (fields.length) {
      this.focusFirstInvalid();
    } else {
      this.failure.set({ title: SAVE_FAILED, message: error.message });
    }
  }

  protected resetPassword(): void {
    const user = this.user();
    if (!user || this.saving()) return;
    // Saca el aviso de guardar, para que se vea el error propio del campo.
    this.newPassword.updateValueAndValidity();
    if (this.newPassword.invalid) {
      this.newPassword.markAsTouched();
      this.newPasswordInput()?.nativeElement.focus();
      return;
    }
    this.saving.set(true);
    this.resetting.set(true);
    this.failure.set(null);
    this.users.resetPassword(user.id, this.newPassword.value).subscribe({
      next: () => {
        this.toasts.show('Contraseña restablecida');
        this.newPassword.reset();
        this.finishReset();
        // El botón estuvo deshabilitado y pudo perder el foco: no queda en el aire.
        if (document.activeElement === document.body) {
          this.newPasswordInput()?.nativeElement.focus();
        }
      },
      error: (error: ApiError) => {
        if (this.destroyed) return;
        this.finishReset();
        if (error.fieldErrors['password']) {
          this.newPassword.setErrors({ server: true });
          this.newPassword.markAsTouched();
          this.newPasswordInput()?.nativeElement.focus();
        } else {
          this.failure.set({
            title: 'No pudimos restablecer la contraseña',
            message: error.message,
          });
        }
      },
    });
  }

  private finishReset(): void {
    this.saving.set(false);
    this.resetting.set(false);
  }

  protected onPasswordEnter(event: Event): void {
    // Sin esto, Enter enviaría el formulario y guardaría los demás campos.
    event.preventDefault();
    this.resetPassword();
  }

  protected deactivate(): void {
    const user = this.user();
    if (!user || this.saving()) return;
    this.saving.set(true);
    this.failure.set(null);
    this.users.deactivate(user.id).subscribe({
      next: () => this.succeeded('Usuario desactivado'),
      // La baja no toca el email: cualquier error va a la alerta.
      error: (error: ApiError) => {
        if (this.destroyed) return;
        this.saving.set(false);
        this.failure.set({ title: SAVE_FAILED, message: error.message });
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
