import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { ErrorMessage } from '../components/ErrorMessage';
import { api, type BoletoPreview } from '../lib/api';
import { formatDay } from '../lib/labels';
import { formatCents } from '../lib/money';
import { PinCanceled, usePin } from '../lib/pin';
import { ListSkeleton } from '../components/Skeleton';

type Tab = 'boleto' | 'recarga';

export function PayPage() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(params.get('aba') === 'recarga' ? 'recarga' : 'boleto');
  return (
    <>
      <header className="page-head">
        <h1>Pagar</h1>
        <span className="muted">O valor sai do saldo da conta na hora</span>
      </header>
      <section className="card narrow">
        <div className="tabs" role="tablist" aria-label="Tipo de pagamento">
          <button type="button" role="tab" aria-selected={tab === 'boleto'} onClick={() => setTab('boleto')}>
            Boleto
          </button>
          <button type="button" role="tab" aria-selected={tab === 'recarga'} onClick={() => setTab('recarga')}>
            Recarga de celular
          </button>
        </div>
        {tab === 'boleto' ? <BoletoForm /> : <RechargeForm />}
      </section>
    </>
  );
}

function BoletoForm() {
  const { withPin } = usePin();
  const [code, setCode] = useState('');
  const [preview, setPreview] = useState<BoletoPreview | null>(null);
  const [description, setDescription] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  async function run(fn: () => Promise<void>) {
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

  function handlePreview(event: FormEvent) {
    event.preventDefault();
    setDone(null);
    void run(async () => setPreview(await api.previewBoleto(code)));
  }

  function handlePay() {
    void run(async () => {
      const paid = await withPin(`Confirme o pagamento de ${formatCents(preview!.amountCents)}`, (pin) =>
        api.payBoleto(code, description || undefined, pin),
      );
      setDone(paid.amountCents);
      setPreview(null);
      setCode('');
      setDescription('');
    });
  }

  return (
    <div className="stack">
      <form onSubmit={handlePreview} className="stack" noValidate>
        <label>
          Código de barras (linha digitável)
          <input
            name="code"
            value={code}
            inputMode="numeric"
            placeholder="47 números"
            onChange={(e) => {
              setCode(e.target.value);
              setPreview(null);
            }}
          />
        </label>
        <div className="actions">
          <button type="submit" disabled={busy || !code.trim()}>Ver boleto</button>
          <button
            type="button"
            className="secondary"
            onClick={() => void run(async () => {
              setCode((await api.exampleBoleto()).code);
              setPreview(null);
              setDone(null);
            })}
          >
            Usar boleto de exemplo
          </button>
        </div>
      </form>

      <ErrorMessage error={error} />
      {done !== null && <p className="alert alert-success" role="status">Boleto de {formatCents(done)} pago.</p>}

      {preview && (
        <div className="inline-form" aria-label="Dados do boleto">
          <span className="muted small">Banco {preview.bankCode}</span>
          <strong className="big-number" data-testid="boleto-amount">{formatCents(preview.amountCents)}</strong>
          <span className={preview.overdue ? 'amount-out' : 'muted'}>
            {preview.dueDate ? `Vence em ${formatDay(preview.dueDate)}${preview.overdue ? ' (vencido)' : ''}` : 'Sem vencimento'}
          </span>
          <label>
            Descrição (opcional)
            <input value={description} maxLength={60} placeholder="Ex.: Conta de luz" onChange={(e) => setDescription(e.target.value)} />
          </label>
          <div className="actions">
            <button onClick={handlePay} disabled={busy || preview.overdue}>{busy ? 'Pagando...' : 'Pagar boleto'}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function RechargeForm() {
  const { withPin } = usePin();
  const [options, setOptions] = useState<{ operators: string[]; amounts: number[] } | null>(null);
  const [operator, setOperator] = useState('');
  const [amount, setAmount] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    api
      .rechargeOptions()
      .then((o) => {
        setOptions(o);
        setOperator(o.operators[0]);
        setAmount(o.amounts[1]);
      })
      .catch(setError);
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const phone = String(new FormData(event.currentTarget).get('phone'));
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await withPin(`Confirme a recarga de ${formatCents(amount)}`, (pin) => api.recharge(operator, phone, amount, pin));
      setDone(`Recarga de ${formatCents(amount)} feita para ${phone}.`);
    } catch (err) {
      if (!(err instanceof PinCanceled)) setError(err);
    } finally {
      setBusy(false);
    }
  }

  if (!options) return error ? <ErrorMessage error={error} /> : <ListSkeleton rows={2} />;

  return (
    <form className="stack" onSubmit={handleSubmit} noValidate>
      <fieldset className="chips">
        <legend>Operadora</legend>
        {options.operators.map((o) => (
          <button type="button" key={o} className="chip" aria-pressed={operator === o} onClick={() => setOperator(o)}>
            {o}
          </button>
        ))}
      </fieldset>
      <label>
        Celular com DDD
        <input name="phone" inputMode="tel" placeholder="(11) 98765-4321" required />
      </label>
      <fieldset className="chips">
        <legend>Valor</legend>
        {options.amounts.map((a) => (
          <button type="button" key={a} className="chip" aria-pressed={amount === a} onClick={() => setAmount(a)}>
            {formatCents(a)}
          </button>
        ))}
      </fieldset>
      <ErrorMessage error={error} />
      {done && <p className="alert alert-success" role="status">{done}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Recarregando...' : `Recarregar ${formatCents(amount)}`}</button>
    </form>
  );
}
