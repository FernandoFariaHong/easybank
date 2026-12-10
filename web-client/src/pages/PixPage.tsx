import QRCode from 'qrcode';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ErrorMessage } from '../components/ErrorMessage';
import { Icon } from '../components/Icon';
import { api, type PixKeys, type Transaction } from '../lib/api';
import { formatCents, parseToCents } from '../lib/money';
import { PinCanceled, usePin } from '../lib/pin';
import { buildPixCode, parsePixCode } from '../lib/pixCode';
import { PageSkeleton } from '../components/Skeleton';

type Pending = { key: string; name: string; amountCents: number | null };

export function PixPage() {
  const { withPin } = usePin();
  const [keys, setKeys] = useState<PixKeys | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  // Receber
  const [receiveKey, setReceiveKey] = useState<string>('');
  const [receiveAmount, setReceiveAmount] = useState<number | undefined>();
  const [code, setCode] = useState('');
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);

  // Pagar com copia e cola
  const [pending, setPending] = useState<Pending | null>(null);
  const [paid, setPaid] = useState<Transaction | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const load = useCallback(async () => {
    const k = await api.pixKeys();
    setKeys(k);
    setReceiveKey((current) => (k.keys.some((x) => x.key === current) ? current : k.keys[0].key));
  }, []);

  useEffect(() => {
    load().catch(setError);
  }, [load]);

  useEffect(() => {
    if (!keys || !receiveKey) return;
    const text = buildPixCode({ key: receiveKey, name: keys.holderName, amountCents: receiveAmount });
    setCode(text);
    setCopied(false);
    QRCode.toDataURL(text, { margin: 1, width: 220, color: { dark: '#1c1611', light: '#fffdf8' } }).then(setQr);
  }, [keys, receiveKey, receiveAmount]);

  async function run(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      if (!(err instanceof PinCanceled)) setError(err);
    } finally {
      setBusy(false);
    }
  }

  function handleRead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPaid(null);
    const parsed = parsePixCode(String(new FormData(event.currentTarget).get('code')));
    if (!parsed) {
      setPending(null);
      setError(new Error('Código Pix inválido. Copie o código inteiro e cole de novo.'));
      return;
    }
    setError(null);
    setPending(parsed);
  }

  function handlePay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pending) return;
    const amountCents = pending.amountCents ?? parseToCents(String(new FormData(event.currentTarget).get('amount') ?? ''));
    if (!amountCents) {
      setError(new Error('Informe um valor válido, por exemplo 150,00.'));
      return;
    }
    void run(async () => {
      const tx = await withPin(`Confirme o Pix de ${formatCents(amountCents)}`, (pin) =>
        api.transfer({ amountCents, pixKey: pending.key, description: 'Pix copia e cola' }, idempotencyKey, pin),
      );
      setPaid(tx);
      setPending(null);
      setIdempotencyKey(crypto.randomUUID());
    });
  }

  if (!keys) return error ? <ErrorMessage error={error} /> : <PageSkeleton cards={2} />;

  return (
    <>
      <header className="page-head">
        <h1>Pix</h1>
        <Link className="text-link" to="/transferir">
          Enviar por chave ou conta
        </Link>
        <Link className="text-link" to="/agendamentos">
          Agendamentos
        </Link>
      </header>

      {error instanceof Error && !('code' in error) ? (
        <p className="alert alert-error" role="alert">{error.message}</p>
      ) : (
        <ErrorMessage error={error} />
      )}

      <div className="pix-grid">
        <section className="card" aria-label="Receber">
          <h2>Receber</h2>
          <label>
            Chave
            <select value={receiveKey} onChange={(e) => setReceiveKey(e.target.value)}>
              {keys.keys.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.kind === 'email' ? `E-mail: ${k.key}` : `Aleatória: ${k.key.slice(0, 8)}…`}
                </option>
              ))}
            </select>
          </label>
          <label>
            Valor (opcional, R$)
            <input
              inputMode="decimal"
              placeholder="Deixe vazio para quem paga escolher"
              onChange={(e) => setReceiveAmount(parseToCents(e.target.value) ?? undefined)}
            />
          </label>
          <div className="qr-box">
            {qr && <img src={qr} width={220} height={220} alt="QR Code Pix para receber" />}
          </div>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              void navigator.clipboard?.writeText(code);
              setCopied(true);
            }}
          >
            <Icon name="copy" size={16} /> {copied ? 'Código copiado' : 'Copiar Pix copia e cola'}
          </button>
          <code className="pix-code" data-testid="pix-code">{code}</code>
        </section>

        <section className="card" aria-label="Pagar com Pix copia e cola">
          <h2>Pagar com copia e cola</h2>
          <form onSubmit={handleRead} className="stack" noValidate>
            <label>
              Código Pix
              <textarea name="code" rows={3} placeholder="Cole aqui o código 00020126..." required />
            </label>
            <button type="submit" className="secondary">Ler código</button>
          </form>

          {pending && (
            <form className="inline-form" onSubmit={handlePay} noValidate aria-label="Confirmar Pix">
              <span>
                Para <b>{pending.name || pending.key}</b>
              </span>
              {pending.amountCents ? (
                <strong className="big-number">{formatCents(pending.amountCents)}</strong>
              ) : (
                <label>
                  Valor (R$)
                  <input name="amount" inputMode="decimal" placeholder="0,00" autoFocus />
                </label>
              )}
              <div className="actions">
                <button type="submit" disabled={busy}>{busy ? 'Enviando...' : 'Pagar Pix'}</button>
                <button type="button" className="secondary" onClick={() => setPending(null)}>Cancelar</button>
              </div>
            </form>
          )}
          {paid && (
            <p className={`alert ${paid.status === 'pending_review' ? 'alert-warning' : 'alert-success'}`} role="status">
              {paid.status === 'pending_review'
                ? `Pix de ${formatCents(paid.amountCents)} em análise de segurança.`
                : `Pix de ${formatCents(paid.amountCents)} enviado.`}
            </p>
          )}
        </section>

        <section className="card pix-keys" aria-label="Minhas chaves">
          <div className="section-head">
            <h2>Minhas chaves</h2>
            <button className="secondary" disabled={busy} onClick={() => void run(async () => setKeys(await api.createPixKey()))}>
              + Chave aleatória
            </button>
          </div>
          <ul className="key-list">
            {keys.keys.map((k) => (
              <li key={k.key}>
                <span className="key-kind">{k.kind === 'email' ? 'E-mail' : 'Aleatória'}</span>
                <code>{k.key}</code>
                {k.id && (
                  <button
                    className="link-button"
                    aria-label={`Apagar chave ${k.key}`}
                    onClick={() => {
                      if (confirm('Apagar esta chave Pix?')) void run(async () => { await api.deletePixKey(k.id!); await load(); });
                    }}
                  >
                    <Icon name="trash" size={18} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
