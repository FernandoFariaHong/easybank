import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <header class="topbar">
      <span class="brand">EasyBank <span class="tag">Gerente</span></span>
      <nav aria-label="Principal">
        <a routerLink="/visao-geral" routerLinkActive="active">Visão geral</a>
        <a routerLink="/analise" routerLinkActive="active">Em análise</a>
        <a routerLink="/clientes" routerLinkActive="active">Clientes</a>
        <a routerLink="/auditoria" routerLinkActive="active">Auditoria</a>
      </nav>
      <button class="link-button" (click)="logout()">Sair</button>
    </header>
    <main class="content">
      <router-outlet />
    </main>
  `,
})
export class ShellComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  logout(): void {
    this.auth.logout();
    void this.router.navigate(['/login']);
  }
}
