import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ErrorMessage } from '../components/ErrorMessage';
import { Icon } from '../components/Icon';
import { PageSkeleton } from '../components/Skeleton';
import { api, type Receipt } from '../lib/api';
import { STATEMENT_TYPE_LABEL, STATUS_LABEL, statementTitle } from '../lib/labels';
import { formatCents } from '../lib/money';

const full = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeStyle: 'medium' });

function receiptText(r: Receipt) {
  return [
    'Comprovante EasyBank',
    `${STATEMENT_TYPE_LABEL[r.type]}: ${statementTitle(r)}`,
    `Valor: ${formatCents(r.amountCents)}`,
    `Data: ${full.format(new Date(r.createdAt))}`,
    r.from ? `De: ${r.from.name} (ag. ${r.from.branch}, conta ${r.from.accountNumber})` : null,
    r.to ? `Para: ${r.to.name} (ag. ${r.to.branch}, conta ${r.to.accountNumber})` : null,
    `Autenticação: ${r.authentication}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function ReceiptPage() {
  const { id } = useParams();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [shared, setShared] = useState('');

  useEffect(() => {
    api.receipt(id!).then(setReceipt).catch(setError);
  }, [id]);

  if (error) return <ErrorMessage error={error} />;
  if (!receipt) return <PageSkeleton cards={1} />;

  async function share() {
    const text = receiptText(receipt!);
    if (navigator.share) {
      await navigator.share({ title: 'Comprovante EasyBank', text }).catch(() => undefined);
    } else {
      await navigator.clipboard.writeText(text);
      setShared('Comprovante copiado. Cole onde quiser enviar.');
    }
  }

  const rows: [string, string][] = [
    ['Tipo', STATEMENT_TYPE_LABEL[receipt.type]],
    ['Data e hora', full.format(new Date(receipt.createdAt))],
    ['Situação', STATUS_LABEL[receipt.status]],
  ];
  if (receipt.description) rows.push(['Descrição', receipt.description]);
  if (receipt.barcode) rows.push(['Código de barras', receipt.barcode]);

  return (
    <>
      <header className="page-head no-print">
        <Link className="back-link" to="/extrato">
          <Icon name="back" size={18} /> Extrato
        </Link>
      </header>

      <article className="card receipt" aria-label="Comprovante">
        <div className="receipt-head">
          <span className="brand">EasyBank</span>
          <span className="muted small">Comprovante</span>
        </div>
        <div className="receipt-amount">
          <span className="muted">{statementTitle(receipt)}</span>
          <strong data-testid="receipt-amount">{formatCents(receipt.amountCents)}</strong>
        </div>
        <dl className="receipt-rows">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {(receipt.from || receipt.to) && (
          <div className="receipt-parties">
            {receipt.from && (
              <section>
                <h3>Quem pagou</h3>
                <p>
                  <b>{receipt.from.name}</b>
                  <br />
                  {receipt.from.bank} · ag. {receipt.from.branch} · conta {receipt.from.accountNumber}
                </p>
              </section>
            )}
            {receipt.to && (
              <section>
                <h3>Quem recebeu</h3>
                <p>
                  <b>{receipt.to.name}</b>
                  <br />
                  {receipt.to.bank} · ag. {receipt.to.branch} · conta {receipt.to.accountNumber}
                </p>
              </section>
            )}
          </div>
        )}
        <p className="receipt-auth">
          Autenticação
          <code>{receipt.authentication.match(/.{1,8}/g)?.join(' ')}</code>
        </p>
        <p className="muted small">Banco fictício, criado para portfólio. Este comprovante não tem valor legal.</p>
      </article>

      <div className="actions no-print">
        <button type="button" onClick={() => window.print()}>
          <Icon name="download" size={18} /> Baixar PDF
        </button>
        <button type="button" className="secondary" onClick={share}>
          <Icon name="share" size={18} /> Compartilhar
        </button>
      </div>
      {shared && (
        <p className="alert alert-success no-print" role="status">
          {shared}
        </p>
      )}
    </>
  );
}
