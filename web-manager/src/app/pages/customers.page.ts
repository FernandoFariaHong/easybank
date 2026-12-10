import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { finalize } from 'rxjs';
import { BrlPipe } from '../core/brl.pipe';
import { ManagerApiService } from '../core/manager-api.service';
import { Customer } from '../core/models';

@Component({
  selector: 'app-customers',
  imports: [BrlPipe],
  template: `
    <section class="card">
      <div class="card-header">
        <h2>Clientes</h2>
        <input
          type="search"
          placeholder="Buscar por nome, e-mail ou conta"
          aria-label="Buscar cliente"
          (input)="search.set($any($event.target).value)"
        />
      </div>

      @if (error()) {
        <p class="alert alert-error" role="alert">{{ error() }}</p>
      }

      @if (loading()) {
        <p class="muted">Carregando...</p>
      } @else {
        <table aria-label="Clientes">
          <thead>
            <tr>
              <th>Cliente</th>
              <th>Conta</th>
              <th class="num">Saldo</th>
              <th>Situação</th>
              <th><span class="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            @for (c of filtered(); track c.id) {
              <tr>
                <td>{{ c.name }}<br /><small class="muted">{{ c.email }}</small></td>
                <td>{{ c.account.number }}</td>
                <td class="num">{{ c.account.balanceCents | brl }}</td>
                <td>
                  <span class="badge" [class.badge-blocked]="c.account.status === 'blocked'">
                    {{ c.account.status === 'active' ? 'Ativa' : 'Bloqueada' }}
                  </span>
                </td>
                <td class="actions"><div class="row-actions">
                  @if (c.account.status === 'active') {
                    <button class="danger" (click)="toggle(c)" [disabled]="busyId() === c.id" [attr.aria-label]="'Bloquear conta de ' + c.name">
                      Bloquear
                    </button>
                  } @else {
                    <button class="secondary" (click)="toggle(c)" [disabled]="busyId() === c.id" [attr.aria-label]="'Desbloquear conta de ' + c.name">
                      Desbloquear
                    </button>
                  }
                </div></td>
              </tr>
            } @empty {
              <tr><td colspan="5" class="empty">Nenhum cliente encontrado.</td></tr>
            }
          </tbody>
        </table>
      }
    </section>
  `,
})
export class CustomersPage implements OnInit {
  private readonly api = inject(ManagerApiService);

  readonly customers = signal<Customer[]>([]);
  readonly search = signal('');
  readonly loading = signal(true);
  readonly busyId = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    if (!term) return this.customers();
    return this.customers().filter(
      (c) => c.name.toLowerCase().includes(term) || c.email.includes(term) || c.account.number.includes(term),
    );
  });

  ngOnInit(): void {
    this.api
      .customers()
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (list) => this.customers.set(list),
        error: () => this.error.set('Não foi possível carregar os clientes.'),
      });
  }

  toggle(customer: Customer): void {
    const next = customer.account.status === 'active' ? 'blocked' : 'active';
    this.busyId.set(customer.id);
    this.error.set(null);
    this.api
      .setAccountStatus(customer.account.id, next)
      .pipe(finalize(() => this.busyId.set(null)))
      .subscribe({
        next: () =>
          this.customers.update((list) =>
            list.map((c) => (c.id === customer.id ? { ...c, account: { ...c.account, status: next } } : c)),
          ),
        error: () => this.error.set('Não foi possível alterar a situação da conta.'),
      });
  }
}
