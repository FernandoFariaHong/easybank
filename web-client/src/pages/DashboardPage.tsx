import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ErrorMessage } from '../components/ErrorMessage';
import { Icon, type IconName } from '../components/Icon';
import { api, type Account, type CardSummary, type SavingsBox, type StatementItem } from '../lib/api';
import { PageSkeleton } from '../components/Skeleton';
import { StatementList } from '../components/StatementList';
import { formatDay, invoiceStatusLabel } from '../lib/labels';
import { formatCents } from '../lib/money';
import { Money, usePreferences } from '../lib/preferences';
import { useCountUp } from '../lib/useCountUp';

const SHORTCUTS: { to: string; label: string; icon: IconName }[] = [
  { to: '/pix', label: 'Área Pix', icon: 'pix' },
  { to: '/pagar', label: 'Pagar boleto', icon: 'barcode' },
  { to: '/transferir', label: 'Transferir', icon: 'send' },
  { to: '/cartao', label: 'Cartão', icon: 'card' },
  { to: '/pagar?aba=recarga', label: 'Recarga', icon: 'phone' },
  { to: '/investimentos', label: 'Caixinhas', icon: 'piggy' },
  { to: '/agendamentos', label: 'Agendamentos', icon: 'calendar' },
  { to: '/extrato', label: 'Comprovantes', icon: 'receipt' },
];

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
  const [card, setCard] = useState<CardSummary | null>(null);
  const [error, setError] = useState<unknown>(null);
  const { hideValues } = usePreferences();
  const animatedBalance = useCountUp(account?.balanceCents ?? 0);
  const savedTotal = boxes?.reduce((sum, b) => sum + b.balanceCents, 0) ?? 0;
  const animatedSaved = useCountUp(savedTotal);

  useEffect(() => {
    Promise.all([api.myAccount(), api.statement({ limit: 50 }), api.savings(), api.card()])
      .then(([acc, statement, savings, cardSummary]) => {
        setAccount(acc);
        setItems(statement.items);
        setBoxes(savings.items);
        setCard(cardSummary);
      })
      .catch(setError);
  }, []);

  if (error) return <ErrorMessage error={error} />;
  if (!account || !items || !boxes || !card) return <PageSkeleton cards={3} />;

  const week = lastSevenDays(items);
  const weekIn = week.reduce((s, d) => s + d.in, 0);
  const weekOut = week.reduce((s, d) => s + d.out, 0);
  const max = Math.max(1, ...week.map((d) => Math.max(d.in, d.out)));
  const totalYield = boxes.reduce((s, b) => s + b.totalYieldCents, 0);
  // Fatura em destaque: a que falta pagar; se não houver, a aberta
  const invoice =
    card.invoices.find((i) => (i.status === 'closed' || i.status === 'overdue') && i.remainingCents > 0) ??
    card.invoices.find((i) => i.month === card.openMonth)!;

  return (
    <>
      <header className="page-head">
        <h1>Início</h1>
        <span className="muted">Conta {account.number}</span>
      </header>

      <div className="dash-grid">
        <section className="card balance-card" aria-label="Saldo">
          <span className="label">Saldo disponível</span>
          <strong data-testid="balance">{hideValues ? 'R$ ••••' : formatCents(animatedBalance)}</strong>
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

        <Link className="card card-summary" to="/cartao" aria-label="Cartão de crédito">
          <div className="section-head">
            <h2>Cartão de crédito</h2>
            <span className={`badge status-badge status-${invoice.status}`}>Fatura {invoiceStatusLabel(invoice, card.invoices).toLowerCase()}</span>
          </div>
          <strong className="big-number">
            <Money cents={invoice.remainingCents || invoice.totalCents} />
          </strong>
          <span className="muted small">
            {invoice.status === 'open' ? `Fecha em ${formatDay(invoice.closingDate)}` : `Vence em ${formatDay(invoice.dueDate)}`}
          </span>
          <span className="small">
            Limite disponível <b><Money cents={card.availableCents} /></b>
            {card.blocked && <span className="badge badge-rejected"> Cartão bloqueado</span>}
          </span>
        </Link>

        <nav className="shortcuts" aria-label="Atalhos">
          {SHORTCUTS.map((s) => (
            <Link key={s.label} className="shortcut" to={s.to}>
              <span className="shortcut-icon">
                <Icon name={s.icon} size={22} />
              </span>
              {s.label}
            </Link>
          ))}
        </nav>

        <section className="card savings-card" aria-label="Resumo das caixinhas">
          <div className="section-head">
            <h2>Caixinhas</h2>
            <Link className="text-link" to="/investimentos">
              Ver todas
            </Link>
          </div>
          <strong className="big-number">{hideValues ? 'R$ ••••' : formatCents(animatedSaved)}</strong>
          <span className="amount-in small">
            <Money cents={totalYield} sign="+" /> rendidos, 100% do CDI
          </span>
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
                      <b><Money cents={box.balanceCents} /></b>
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
              <span className="dot dot-in" /> Entradas <b className="amount-in"><Money cents={weekIn} /></b>
              <span className="dot dot-out" /> Saídas <b><Money cents={weekOut} /></b>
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
          <div className="section-head">
            <h2>Extrato</h2>
            <Link className="text-link" to="/extrato">
              Ver extrato completo
            </Link>
          </div>
          {items.length === 0 ? (
            <p className="muted">Nenhuma movimentação ainda.</p>
          ) : (
            <StatementList items={items.slice(0, 8)} />
          )}
        </section>
      </div>
    </>
  );
}
