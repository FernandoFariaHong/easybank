import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BrlPipe } from '../core/brl.pipe';
import { ManagerApiService } from '../core/manager-api.service';
import { LedgerCheck, Overview } from '../core/models';

@Component({
  selector: 'app-overview',
  imports: [BrlPipe, RouterLink],
  template: `
    <header class="page-head">
      <h1>Visão geral</h1>
      <p class="muted">Números do banco agora, direto do banco de dados.</p>
    </header>

    @if (error()) {
      <p class="alert alert-error" role="alert">{{ error() }}</p>
    }

    @if (data(); as d) {
      <div class="kpis">
        <article class="kpi kpi-hero">
          <span>Dinheiro dos clientes em conta</span>
          <strong>{{ d.depositsCents | brl }}</strong>
          <small>+ {{ d.savingsCents | brl }} guardados em caixinhas</small>
        </article>
        <a class="kpi" routerLink="/analise" [class.kpi-alert]="d.pendingReviews > 0">
          <span>Em análise antifraude</span>
          <strong>{{ d.pendingReviews }}</strong>
          <small>{{ d.pendingCents | brl }} reservados</small>
        </a>
        <a class="kpi" routerLink="/clientes">
          <span>Clientes</span>
          <strong>{{ d.customers }}</strong>
          <small>{{ d.blockedAccounts }} conta(s) bloqueada(s)</small>
        </a>
        <article class="kpi">
          <span>Últimas 24 horas</span>
          <strong>{{ d.transfers24h + d.bills24h }}</strong>
          <small>{{ d.transfers24h }} Pix/transferências · {{ d.bills24h }} boletos e recargas</small>
        </article>
        <article class="kpi">
          <span>Saldo devedor dos cartões</span>
          <strong>{{ d.cardOutstandingCents | brl }}</strong>
          <small>compras menos pagamentos</small>
        </article>
        <article class="kpi">
          <span>Pagamentos agendados</span>
          <strong>{{ d.scheduled }}</strong>
          <button class="link-button" (click)="runScheduled()" [disabled]="running()">Rodar vencidos agora</button>
        </article>
      </div>
    } @else if (!error()) {
      <p class="muted">Carregando...</p>
    }

    <section class="card" aria-label="Conferência do livro-razão">
      <div class="card-header">
        <div>
          <h2>Conferência do livro-razão</h2>
          <p class="muted">Cada saldo precisa bater com a soma dos lançamentos, e o razão inteiro precisa somar zero.</p>
        </div>
        <button (click)="check()" [disabled]="checking()">{{ checking() ? 'Conferindo...' : 'Conferir agora' }}</button>
      </div>
      @if (ledger(); as l) {
        <p class="alert" [class.alert-success]="l.ok" [class.alert-error]="!l.ok" role="status">
          @if (l.ok) {
            Tudo certo: {{ l.accounts }} contas batem com {{ l.journals }} lançamentos ({{ l.lines }} linhas). Soma do razão: {{ l.sumOfAllLinesCents | brl }}.
          } @else {
            {{ l.mismatches.length }} conta(s) com diferença. Soma do razão: {{ l.sumOfAllLinesCents | brl }}.
          }
        </p>
        @if (l.mismatches.length) {
          <table aria-label="Contas com diferença">
            <thead><tr><th>Conta</th><th class="num">Saldo</th><th class="num">Razão</th></tr></thead>
            <tbody>
              @for (m of l.mismatches; track m.accountId) {
                <tr><td>{{ m.number }}</td><td class="num">{{ m.balanceCents | brl }}</td><td class="num">{{ m.ledgerCents | brl }}</td></tr>
              }
            </tbody>
          </table>
        }
      }
    </section>
  `,
})
export class OverviewPage implements OnInit {
  private readonly api = inject(ManagerApiService);
  readonly data = signal<Overview | null>(null);
  readonly ledger = signal<LedgerCheck | null>(null);
  readonly error = signal<string | null>(null);
  readonly checking = signal(false);
  readonly running = signal(false);

  ngOnInit(): void {
    this.load();
    this.check();
  }

  load(): void {
    this.api.overview().subscribe({
      next: (d) => this.data.set(d),
      error: () => this.error.set('Não foi possível carregar a visão geral.'),
    });
  }

  check(): void {
    this.checking.set(true);
    this.api.ledgerCheck().subscribe({
      next: (l) => (this.ledger.set(l), this.checking.set(false)),
      error: () => (this.error.set('Não foi possível conferir o livro-razão.'), this.checking.set(false)),
    });
  }

  runScheduled(): void {
    this.running.set(true);
    this.api.runScheduled().subscribe({
      next: () => (this.running.set(false), this.load()),
      error: () => (this.error.set('Não foi possível rodar os agendamentos.'), this.running.set(false)),
    });
  }
}
