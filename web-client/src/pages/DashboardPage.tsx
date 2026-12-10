import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ErrorMessage } from '../components/ErrorMessage';
import { Icon } from '../components/Icon';
import { api, type Account, type SavingsBox, type StatementItem } from '../lib/api';
import { formatCents } from '../lib/money';
import { useCountUp } from '../lib/useCountUp';

const STATUS_LABEL: Record<StatementItem['status'], string> = {
  completed: 'Concluída',
  pending_review: 'Em análise',
  rejected: 'Recusada',
};

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });

/** Soma entradas e saídas por dia nos últimos 7 dias (transações recusadas não contam). */
function lastSevenDays(items: StatementItem[]) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (6 - i));
    return { date: d, in: 0, out: 0 };
  });
  for (const item of items) {
    if (item.status === 'rejected') continue;
    const d = new Date(item.createdAt);
    d.setHours(0, 0, 0, 0);
    const day = days.find((x) => x.date.getTime() === d.getTime());
    if (day) day[item.direction] += item.amountCents;
  }
  return days;
}

export function DashboardPage() {
  const [account, setAccount] = useState<Account | null>(null);
  const [items, setItems] = useState<StatementItem[] | null>(null);
  const [boxes, setBoxes] = useState<SavingsBox[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const animatedBalance = useCountUp(account?.balanceCents ?? 0);
  const savedTotal = boxes?.reduce((sum, b) => sum + b.balanceCents, 0) ?? 0;
  const animatedSaved = useCountUp(savedTotal);

  useEffect(() => {
    Promise.all([api.myAccount(), api.statement(50), api.savings()])
      .then(([acc, statement, savings]) => {
        setAccount(acc);
        setItems(statement.items);
        setBoxes(savings.items);
      })
      .catch(setError);
  }, []);

  if (error) return <ErrorMessage error={error} />;
  if (!account || !items || !boxes) return <p className="muted">Carregando...</p>;

  const week = lastSevenDays(items);
  const weekIn = week.reduce((s, d) => s + d.in, 0);
  const weekOut = week.reduce((s, d) => s + d.out, 0);
  const max = Math.max(1, ...week.map((d) => Math.max(d.in, d.out)));
  const totalYield = boxes.reduce((s, b) => s + b.totalYieldCents, 0);

  return (
    <>
      <header className="page-head">
        <h1>Início</h1>
        <span className="muted">Conta {account.number}</span>
      </header>

      <div className="dash-grid">
        <section className="card balance-card" aria-label="Saldo">
          <span className="label">Saldo disponível</span>
          <strong data-testid="balance">{formatCents(animatedBalance)}</strong>
          <div className="quick-actions">
            <Link className="quick" to="/transferir">
              <Icon name="pix" />
              Transferir ou Pix
            </Link>
            <Link className="quick" to="/investimentos">
              <Icon name="plus" />
              Guardar dinheiro
            </Link>
          </div>
        </section>

        <section className="card savings-card" aria-label="Resumo das caixinhas">
          <div className="section-head">
            <h2>Caixinhas</h2>
            <Link className="text-link" to="/investimentos">
              Ver todas
            </Link>
          </div>
          <strong className="big-number">{formatCents(animatedSaved)}</strong>
          <span className="amount-in small">+ {formatCents(totalYield)} rendidos, 100% do CDI</span>
          {boxes.length === 0 ? (
            <p className="muted">Crie uma caixinha para separar dinheiro e fazer ele render.</p>
          ) : (
            <ul className="mini-boxes">
              {boxes.slice(0, 3).map((box) => {
                const progress = box.goalCents ? Math.min(100, (box.balanceCents / box.goalCents) * 100) : null;
                return (
                  <li key={box.id}>
                    <div className="box-head">
                      <span>{box.name}</span>
                      <b>{formatCents(box.balanceCents)}</b>
                    </div>
                    {progress !== null && (
                      <div className="progress thin" aria-hidden="true">
                        <div style={{ width: `${progress}%` }} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="card chart-card" aria-label="Entradas e saídas dos últimos 7 dias">
          <div className="section-head">
            <h2>Últimos 7 dias</h2>
            <div className="legend">
              <span className="dot dot-in" /> Entradas <b className="amount-in">{formatCents(weekIn)}</b>
              <span className="dot dot-out" /> Saídas <b>{formatCents(weekOut)}</b>
            </div>
          </div>
          <div className="bars">
            {week.map((d) => (
              <div className="bar-day" key={d.date.toISOString()} title={`${weekday.format(d.date)}: entrou ${formatCents(d.in)}, saiu ${formatCents(d.out)}`}>
                <div className="bar-pair">
                  <span className="bar bar-in" style={{ height: `${(d.in / max) * 100}%` }} />
                  <span className="bar bar-out" style={{ height: `${(d.out / max) * 100}%` }} />
                </div>
                <span className="bar-label">{weekday.format(d.date).replace('.', '')}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="card statement-card">
          <h2>Extrato</h2>
          {items.length === 0 ? (
            <p className="muted">Nenhuma movimentação ainda.</p>
          ) : (
            <ul className="statement" aria-label="Extrato">
              {items.map((item) => (
                <li key={item.id}>
                  <span className={`tx-icon ${item.direction === 'in' ? 'tx-in' : 'tx-out'}`} aria-hidden="true">
                    {item.direction === 'in' ? '↓' : '↑'}
                  </span>
                  <div>
                    <strong>
                      {item.type === 'pix' ? 'Pix' : 'Transferência'} {item.direction === 'in' ? 'recebido(a) de' : 'para'}{' '}
                      {item.counterpart.name}
                    </strong>
                    <span className="muted">
                      {dateFormat.format(new Date(item.createdAt))}
                      {item.description ? ` · ${item.description}` : ''}
                    </span>
                  </div>
                  <div className="statement-right">
                    <span className={item.direction === 'in' ? 'amount-in' : 'amount-out'}>
                      {item.direction === 'in' ? '+' : '−'} {formatCents(item.amountCents)}
                    </span>
                    {item.status !== 'completed' && <span className={`badge badge-${item.status}`}>{STATUS_LABEL[item.status]}</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
