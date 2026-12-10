import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ErrorMessage } from '../components/ErrorMessage';
import { api, type Transaction } from '../lib/api';
import { formatCents, parseToCents } from '../lib/money';

type Mode = 'pix' | 'account';

export function TransferPage() {
  const [mode, setMode] = useState<Mode>('pix');
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<Transaction | null>(null);
  const [loading, setLoading] = useState(false);
  // Uma chave por tentativa: se a requisição for repetida (duplo clique, retry), a API não debita duas vezes
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    const form = new FormData(event.currentTarget);
    const amountCents = parseToCents(String(form.get('amount')));
    setError(null);

    if (!amountCents) {
      setError(new Error('invalid-amount'));
      return;
    }

    const destination = String(form.get('destination')).trim();
    setLoading(true);
    try {
      const tx = await api.transfer(
        {
          amountCents,
          ...(mode === 'pix' ? { pixKey: destination } : { toAccountNumber: destination }),
          description: String(form.get('description') || '') || undefined,
        },
        idempotencyKey,
      );
      setResult(tx);
      setIdempotencyKey(crypto.randomUUID());
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  const head = (
    <header className="page-head">
      <h1>Transferir</h1>
      <span className="muted">Pix por e-mail ou transferência pelo número da conta</span>
    </header>
  );

  if (result) {
    const pending = result.status === 'pending_review';
    return (
      <>
      {head}
      <section className="card narrow result-card" aria-live="polite">
        <span className={`result-icon ${pending ? 'is-pending' : ''}`} aria-hidden="true">{pending ? '!' : '✓'}</span>
        <h2>{pending ? 'Transferência em análise' : 'Transferência realizada!'}</h2>
        <p className={`alert ${pending ? 'alert-warning' : 'alert-success'}`} role="status">
          {pending
            ? `O valor de ${formatCents(result.amountCents)} foi reservado e será liberado após a análise de segurança.`
            : `${formatCents(result.amountCents)} enviados com sucesso.`}
        </p>
        <div className="actions">
          <Link className="button" to="/">
            Voltar ao início
          </Link>
          <button className="secondary" onClick={() => setResult(null)}>
            Nova transferência
          </button>
        </div>
      </section>
      </>
    );
  }

  return (
    <>
    {head}
    <form className="card narrow" onSubmit={handleSubmit} noValidate>
      <h2>Para quem?</h2>
      <div className="tabs" role="tablist" aria-label="Tipo de transferência">
        <button type="button" role="tab" aria-selected={mode === 'pix'} onClick={() => setMode('pix')}>
          Pix
        </button>
        <button type="button" role="tab" aria-selected={mode === 'account'} onClick={() => setMode('account')}>
          Número da conta
        </button>
      </div>

      {error instanceof Error && error.message === 'invalid-amount' ? (
        <p className="alert alert-error" role="alert">
          Informe um valor válido, por exemplo 150,00.
        </p>
      ) : (
        <ErrorMessage error={error} />
      )}

      <label>
        {mode === 'pix' ? 'Chave Pix (e-mail)' : 'Número da conta'}
        <input
          key={mode}
          name="destination"
          type={mode === 'pix' ? 'email' : 'text'}
          inputMode={mode === 'pix' ? 'email' : 'numeric'}
          required
        />
      </label>
      <label>
        Valor (R$)
        <input name="amount" inputMode="decimal" placeholder="0,00" required />
      </label>
      <label>
        Descrição (opcional)
        <input name="description" maxLength={140} />
      </label>
      <button type="submit" disabled={loading}>
        {loading ? 'Enviando...' : 'Transferir'}
      </button>
    </form>
    </>
  );
}
