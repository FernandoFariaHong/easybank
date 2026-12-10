import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ErrorMessage } from '../components/ErrorMessage';
import { Icon } from '../components/Icon';
import { api, type Contact, type Transaction } from '../lib/api';
import { formatCents, parseToCents } from '../lib/money';
import { PinCanceled, usePin } from '../lib/pin';

type Mode = 'pix' | 'account';

export function TransferPage() {
  const [mode, setMode] = useState<Mode>('pix');
  const [destination, setDestination] = useState('');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const { withPin } = usePin();

  useEffect(() => {
    api.contacts().then(setContacts).catch(() => undefined);
  }, []);

  async function toggleFavorite(c: Contact) {
    await api.setFavorite(c.accountNumber, !c.favorite).catch(() => undefined);
    setContacts((list) =>
      list.map((x) => (x.accountNumber === c.accountNumber ? { ...x, favorite: !c.favorite } : x)).sort((a, b) => Number(b.favorite) - Number(a.favorite)),
    );
  }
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

    const target = destination.trim();
    setLoading(true);
    try {
      const tx = await withPin(`Confirme o envio de ${formatCents(amountCents)}`, (pin) =>
        api.transfer(
          {
            amountCents,
            ...(mode === 'pix' ? { pixKey: target } : { toAccountNumber: target }),
            description: String(form.get('description') || '') || undefined,
          },
          idempotencyKey,
          pin,
        ),
      );
      setResult(tx);
      setIdempotencyKey(crypto.randomUUID());
      api.contacts().then(setContacts).catch(() => undefined);
    } catch (err) {
      if (!(err instanceof PinCanceled)) setError(err);
    } finally {
      setLoading(false);
    }
  }

  const head = (
    <header className="page-head">
      <h1>Transferir</h1>
      <span className="muted">Pix por chave ou transferência pelo número da conta</span>
      <Link className="text-link" to="/agendamentos">
        Agendar para outro dia
      </Link>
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
    {contacts.length > 0 && (
      <section className="card narrow" aria-label="Contatos">
        <h2>Contatos</h2>
        <ul className="contacts">
          {contacts.map((c) => (
            <li key={c.accountNumber}>
              <button
                type="button"
                className="contact"
                onClick={() => {
                  setMode('account');
                  setDestination(c.accountNumber);
                }}
              >
                <span className="avatar" aria-hidden="true">{c.name.charAt(0)}</span>
                <span className="contact-name">{c.name.split(' ')[0]}</span>
              </button>
              <button
                type="button"
                className={`star ${c.favorite ? 'is-on' : ''}`}
                aria-pressed={c.favorite}
                aria-label={c.favorite ? `Tirar ${c.name} dos favoritos` : `Favoritar ${c.name}`}
                onClick={() => toggleFavorite(c)}
              >
                <Icon name="star" size={14} />
              </button>
            </li>
          ))}
        </ul>
      </section>
    )}
    <form className="card narrow" onSubmit={handleSubmit} noValidate>
      <h2>Para quem?</h2>
      <div className="tabs" role="tablist" aria-label="Tipo de transferência">
        <button type="button" role="tab" aria-selected={mode === 'pix'} onClick={() => (setMode('pix'), setDestination(''))}>
          Pix
        </button>
        <button type="button" role="tab" aria-selected={mode === 'account'} onClick={() => (setMode('account'), setDestination(''))}>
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
        {mode === 'pix' ? 'Chave Pix (e-mail ou aleatória)' : 'Número da conta'}
        <input
          name="destination"
          type="text"
          inputMode={mode === 'pix' ? 'email' : 'numeric'}
          autoComplete="off"
          required
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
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
