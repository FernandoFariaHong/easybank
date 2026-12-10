import { DatePipe, JsonPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { ManagerApiService } from '../core/manager-api.service';
import { AuditEntry } from '../core/models';

const FILTERS = [
  { value: '', label: 'Tudo' },
  { value: 'auth.', label: 'Acesso' },
  { value: 'transfer.', label: 'Transferências' },
  { value: 'boleto.', label: 'Boletos' },
  { value: 'schedule.', label: 'Agendamentos' },
  { value: 'card.', label: 'Cartão' },
  { value: 'pix.', label: 'Pix' },
  { value: 'account.', label: 'Contas' },
];

@Component({
  selector: 'app-audit',
  imports: [DatePipe, JsonPipe],
  template: `
    <header class="page-head">
      <h1>Auditoria</h1>
      <p class="muted">Quem fez o quê, quando e de onde. Os registros não podem ser alterados nem apagados.</p>
    </header>
    <section class="card">
      <div class="chips" role="group" aria-label="Filtrar por área">
        @for (f of filters; track f.value) {
          <button class="chip" [attr.aria-pressed]="action() === f.value" (click)="select(f.value)">{{ f.label }}</button>
        }
      </div>
      @if (error()) {
        <p class="alert alert-error" role="alert">{{ error() }}</p>
      }
      @if (items(); as list) {
        @if (list.length === 0) {
          <p class="muted">Nenhum registro nesta área.</p>
        } @else {
          <table aria-label="Registros de auditoria">
            <thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>Detalhes</th><th>Origem</th></tr></thead>
            <tbody>
              @for (e of list; track e.id) {
                <tr>
                  <td class="nowrap">{{ e.createdAt | date: 'dd/MM HH:mm:ss' }}</td>
                  <td>{{ e.actor?.name ?? 'sistema' }} @if (e.actor) { <span class="muted">({{ e.actor.role === 'manager' ? 'gerente' : 'cliente' }})</span> }</td>
                  <td><code>{{ e.action }}</code></td>
                  <td class="meta">{{ hasMeta(e) ? (e.metadata | json) : '' }}</td>
                  <td class="muted small">{{ e.ip ?? '' }}<br />{{ e.requestId?.slice(0, 8) }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
      } @else {
        <p class="muted">Carregando...</p>
      }
    </section>
  `,
})
export class AuditPage implements OnInit {
  private readonly api = inject(ManagerApiService);
  readonly filters = FILTERS;
  readonly action = signal('');
  readonly items = signal<AuditEntry[] | null>(null);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.load();
  }

  hasMeta(e: AuditEntry): boolean {
    return !!e.metadata && Object.keys(e.metadata).length > 0;
  }

  select(value: string): void {
    this.action.set(value);
    this.load();
  }

  private load(): void {
    this.items.set(null);
    this.api.audit(this.action() || undefined).subscribe({
      next: (rows) => this.items.set(rows),
      error: () => this.error.set('Não foi possível carregar a auditoria.'),
    });
  }
}
