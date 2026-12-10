import { Link } from 'react-router';
import type { StatementItem } from '../lib/api';
import { STATUS_LABEL, statementTitle } from '../lib/labels';
import { Money } from '../lib/preferences';

const dateFormat = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Lista do extrato; cada linha abre o comprovante. */
export function StatementList({ items, label = 'Extrato' }: { items: StatementItem[]; label?: string }) {
  return (
    <ul className="statement" aria-label={label}>
      {items.map((item) => (
        <li key={item.id}>
          <Link className="statement-link" to={`/comprovante/${item.id}`} aria-label={`${statementTitle(item)}: ver comprovante`}>
            <span className={`tx-icon ${item.direction === 'in' ? 'tx-in' : 'tx-out'}`} aria-hidden="true">
              {item.direction === 'in' ? '↓' : '↑'}
            </span>
            <div className="statement-main">
              <strong>{statementTitle(item)}</strong>
              <span className="muted">
                {dateFormat.format(new Date(item.createdAt))}
                {item.description ? ` · ${item.description}` : ''}
              </span>
            </div>
            <div className="statement-right">
              <span className={item.direction === 'in' ? 'amount-in' : 'amount-out'}>
                <Money cents={item.amountCents} sign={item.direction === 'in' ? '+' : '−'} />
              </span>
              {item.status !== 'completed' && <span className={`badge badge-${item.status}`}>{STATUS_LABEL[item.status]}</span>}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
