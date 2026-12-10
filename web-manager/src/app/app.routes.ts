import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { AuthService } from './core/auth.service';
import { AuditPage } from './pages/audit.page';
import { CustomersPage } from './pages/customers.page';
import { LoginPage } from './pages/login.page';
import { OverviewPage } from './pages/overview.page';
import { ShellComponent } from './pages/shell.component';
import { TransactionsPage } from './pages/transactions.page';

const requireManager: CanActivateFn = () =>
  inject(AuthService).isAuthenticated() || inject(Router).createUrlTree(['/login']);

export const routes: Routes = [
  { path: 'login', component: LoginPage },
  {
    path: '',
    component: ShellComponent,
    canActivate: [requireManager],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'visao-geral' },
      { path: 'visao-geral', component: OverviewPage, title: 'Visão geral · EasyBank Gerente' },
      { path: 'analise', component: TransactionsPage, title: 'Em análise · EasyBank Gerente' },
      { path: 'clientes', component: CustomersPage, title: 'Clientes · EasyBank Gerente' },
      { path: 'auditoria', component: AuditPage, title: 'Auditoria · EasyBank Gerente' },
    ],
  },
  { path: '**', redirectTo: '' },
];
