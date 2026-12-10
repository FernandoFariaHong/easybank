import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

const TOKEN_KEY = 'easybank.manager.token';

export class NotManagerError extends Error {}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly token = signal<string | null>(sessionStorage.getItem(TOKEN_KEY));

  readonly isAuthenticated = computed(() => this.token() !== null);

  getToken(): string | null {
    return this.token();
  }

  /** Só aceita usuários com papel de gerente. */
  async login(email: string, password: string): Promise<void> {
    const res = await firstValueFrom(
      this.http.post<{ token: string; user: { role: string } }>('/api/auth/login', { email, password }),
    );
    if (res.user.role !== 'manager') throw new NotManagerError();
    sessionStorage.setItem(TOKEN_KEY, res.token);
    this.token.set(res.token);
  }

  logout(): void {
    sessionStorage.removeItem(TOKEN_KEY);
    this.token.set(null);
  }
}

export function loginErrorMessage(error: unknown): string {
  if (error instanceof NotManagerError) return 'Acesso restrito a gerentes.';
  if (error instanceof HttpErrorResponse && error.status === 401) return 'E-mail ou senha incorretos.';
  if (error instanceof HttpErrorResponse && error.status === 0) return 'Sem conexão com o servidor.';
  return 'Não foi possível entrar. Tente novamente.';
}
