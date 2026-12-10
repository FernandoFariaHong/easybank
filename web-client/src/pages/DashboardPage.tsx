import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ErrorMessage } from '../components/ErrorMessage';
import { api, type Account, type StatementItem } from '../lib/api';
import { formatCents } from '../lib/money';

const STATUS_LABEL: Record<StatementItem['status'], string> = {
  completed: 'Concluída',
  pending_review: 'Em análise',
  rejected: 'Recusada',
};

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function DashboardPage() {
  const [account, setAccount] = useState<Account | null>(null);
  const [items, setItems] = useState<StatementItem[] | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    Promise.all([api.myAccount(), api.statement()])
      .then(([acc, statement]) => {
        setAccount(acc);
        setItems(statement.items);
      })
      .catch(setError);
  }, []);

  if (error) return <ErrorMessage error={error} />;
  if (!account || !items) return <p className="muted">Carregando...</p>;

  return (
    <>
      <section className="card balance-card" aria-label="Saldo">
        <span className="muted">Saldo disponível</span>
        <strong data-testid="balance">{formatCents(account.balanceCents)}</strong>
        <span className="muted">Conta {account.number}</span>
        <Link className="button" to="/transferir">
          Transferir ou Pix
        </Link>
      </section>

      <section className="card">
        <h2>Extrato</h2>
        {items.length === 0 ? (
          <p className="muted">Nenhuma movimentação ainda.</p>
        ) : (
          <ul className="statement" aria-label="Extrato">
            {items.map((item) => (
              <li key={item.id}>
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
    </>
  );
}
