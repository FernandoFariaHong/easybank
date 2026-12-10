import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService, loginErrorMessage } from '../core/auth.service';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule],
  template: `
    <div class="auth-page">
      <form class="card auth-card" [formGroup]="form" (ngSubmit)="submit()">
        <h1 class="brand">EasyBank <span class="tag">Gerente</span></h1>
        <h2>Acesso ao painel</h2>
        @if (error()) {
          <p class="alert alert-error" role="alert">{{ error() }}</p>
        }
        <label>
          E-mail
          <input formControlName="email" type="email" autocomplete="email" />
        </label>
        <label>
          Senha
          <input formControlName="password" type="password" autocomplete="current-password" />
        </label>
        <button type="submit" [disabled]="loading() || form.invalid">{{ loading() ? 'Entrando...' : 'Entrar' }}</button>
      </form>
    </div>
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);

  async submit(): Promise<void> {
    if (this.form.invalid) return;
    this.loading.set(true);
    this.error.set(null);
    try {
      const { email, password } = this.form.getRawValue();
      await this.auth.login(email, password);
      await this.router.navigate(['/visao-geral']);
    } catch (err) {
      this.error.set(loginErrorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }
}
