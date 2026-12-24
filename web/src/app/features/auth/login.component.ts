import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { LucideDynamicIcon, LucideLock, LucideTriangleAlert } from '@lucide/angular';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth/auth.service';
import { ApiError } from '../../core/http/api-error';
import { TicketRowComponent } from '../tickets/ticket-row.component';
import { LOGIN_SAMPLE } from './login-sample';
import { safeReturnUrl } from './return-url';

// Las cuentas de Data/Seed.cs. Solo el email: la contraseña de demo es un secreto.
const DEMO_ACCOUNTS = [
  { label: 'Cliente', email: 'pablo.gimenez@paranasur.test' },
  { label: 'Técnico', email: 'tomas.rinaldi@ticketdesk.test' },
  { label: 'Admin', email: 'martin.acosta@ticketdesk.test' },
];

@Component({
  selector: 'app-login',
  imports: [LucideDynamicIcon, ReactiveFormsModule, TicketRowComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly emailInput = viewChild.required<ElementRef<HTMLInputElement>>('emailInput');
  private readonly passwordInput =
    viewChild.required<ElementRef<HTMLInputElement>>('passwordInput');

  // Mismos límites que LoginRequest en AuthDtos.cs.
  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, Validators.maxLength(128)]],
  });
  protected readonly sending = signal(false);
  protected readonly error = signal<ApiError | null>(null);

  protected readonly demo = environment.demo;
  protected readonly demoAccounts = DEMO_ACCOUNTS;
  protected readonly sample = LOGIN_SAMPLE;
  protected readonly lockIcon = LucideLock;
  protected readonly alertIcon = LucideTriangleAlert;

  protected invalid(name: 'email' | 'password'): boolean {
    const control = this.form.controls[name];
    return control.touched && control.invalid;
  }

  protected useDemo(email: string): void {
    this.form.controls.email.setValue(email);
    this.passwordInput().nativeElement.focus();
  }

  protected submit(): void {
    if (this.sending()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      const first = this.form.controls.email.invalid ? this.emailInput() : this.passwordInput();
      first.nativeElement.focus();
      return;
    }
    this.sending.set(true);
    this.error.set(null);
    const { email, password } = this.form.getRawValue();
    this.auth.login(email, password).subscribe({
      next: (user) => {
        const returnUrl = safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl'));
        const home = user.role === 'Admin' ? '/admin/tablero' : '/tickets';
        void this.router.navigateByUrl(returnUrl ?? home);
      },
      // errorInterceptor ya entrega un ApiError con el mensaje para mostrar.
      error: (error: ApiError) => {
        this.sending.set(false);
        this.error.set(error);
        this.form.controls.password.reset();
        this.passwordInput().nativeElement.focus();
      },
    });
  }
}
