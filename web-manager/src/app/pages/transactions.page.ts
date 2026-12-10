import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { finalize } from 'rxjs';
import { BrlPipe } from '../core/brl.pipe';
import { ManagerApiService } from '../core/manager-api.service';
import { ManagerTransaction, RISK_REASON_LABEL } from '../core/models';

@Component({
  selector: 'app-transactions',
  imports: [BrlPipe, DatePipe],
  template: `
    <section class="card">
      <div class="card-header">
        <h2>Transações em análise</h2>
        <button class="secondary" (click)="load()" [disabled]="loading()">Atualizar</button>
      </div>
      <p class="muted">Transferências que o antifraude marcou como suspeitas. O valor já saiu da conta de origem e aguarda a sua decisão.</p>

      @if (message()) {
        <p class="alert alert-success" role="status">{{ message() }}</p>
      }
      @if (error()) {
        <p class="alert alert-error" role="alert">{{ error() }}</p>
      }

      @if (loading() && transactions().length === 0) {
        <p class="muted">Carregando...</p>
      } @else if (transactions().length === 0) {
        <p class="empty">Nenhuma transação aguardando análise.</p>
      } @else {
        <table aria-label="Transações em análise">
          <thead>
            <tr>
              <th>Data</th>
              <th>De</th>
              <th>Para</th>
              <th class="num">Valor</th>
              <th>Risco</th>
              <th><span class="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody>
            @for (tx of transactions(); track tx.id) {
              <tr>
                <td>{{ tx.createdAt | date: 'dd/MM/yy HH:mm' }}</td>
                <td>{{ tx.from.name }}<br /><small class="muted">Conta {{ tx.from.accountNumber }}</small></td>
                <td>{{ tx.to.name }}<br /><small class="muted">Conta {{ tx.to.accountNumber }}</small></td>
                <td class="num"><strong>{{ tx.amountCents | brl }}</strong></td>
                <td>
                  <span class="score" [class.score-high]="(tx.riskScore ?? 0) >= 85">{{ tx.riskScore ?? 0 }}</span>
                  <div class="reasons">
                    @for (reason of tx.riskReasons; track reason) {
                      <span class="chip">{{ reasonLabel(reason) }}</span>
                    }
                  </div>
                </td>
                <td class="actions"><div class="row-actions">
                  <button (click)="review(tx, 'approve')" [disabled]="busyId() === tx.id" [attr.aria-label]="'Aprovar transação de ' + tx.from.name">
                    Aprovar
                  </button>
                  <button class="danger" (click)="review(tx, 'reject')" [disabled]="busyId() === tx.id" [attr.aria-label]="'Recusar transação de ' + tx.from.name">
                    Recusar
                  </button>
                </div></td>
              </tr>
            }
          </tbody>
        </table>
      }
    </section>
  `,
})
export class TransactionsPage implements OnInit {
  private readonly api = inject(ManagerApiService);

  readonly transactions = signal<ManagerTransaction[]>([]);
  readonly loading = signal(false);
  readonly busyId = signal<string | null>(null);
  readonly message = signal<string | null>(null);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  reasonLabel(reason: string): string {
    return RISK_REASON_LABEL[reason] ?? reason;
  }

  load(): void {
    this.loading.set(true);
    this.api
      .transactions('pending_review')
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (list) => this.transactions.set(list),
        error: () => this.error.set('Não foi possível carregar as transações.'),
      });
  }

  review(tx: ManagerTransaction, decision: 'approve' | 'reject'): void {
    this.busyId.set(tx.id);
    this.message.set(null);
    this.error.set(null);
    this.api
      .review(tx.id, decision)
      .pipe(finalize(() => this.busyId.set(null)))
      .subscribe({
        next: () => {
          this.transactions.update((list) => list.filter((t) => t.id !== tx.id));
          this.message.set(
            decision === 'approve'
              ? `Transação de ${tx.from.name} aprovada: o valor foi creditado para ${tx.to.name}.`
              : `Transação de ${tx.from.name} recusada: o valor voltou para a conta de origem.`,
          );
        },
        // 409: outro gerente já decidiu esta transação
        error: () => {
          this.error.set('Não foi possível concluir. A transação pode já ter sido analisada.');
          this.load();
        },
      });
  }
}
