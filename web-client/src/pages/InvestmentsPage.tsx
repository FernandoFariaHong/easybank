import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ErrorMessage } from '../components/ErrorMessage';
import { api, type Account, type CdiRate, type SavingsBox } from '../lib/api';
import { formatCents, parseToCents } from '../lib/money';
import { useCountUp } from '../lib/useCountUp';
import { PageSkeleton } from '../components/Skeleton';

const percent = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Action = { boxId: string; kind: 'deposit' | 'withdraw' } | null;

export function InvestmentsPage() {
  const [account, setAccount] = useState<Account | null>(null);
  const [rate, setRate] = useState<CdiRate | null>(null);
  const [boxes, setBoxes] = useState<SavingsBox[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [action, setAction] = useState<Action>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const animatedTotal = useCountUp(boxes?.reduce((sum, b) => sum + b.balanceCents, 0) ?? 0);

  const load = useCallback(async () => {
    const [acc, cdi, list] = await Promise.all([api.myAccount(), api.savingsRate(), api.savings()]);
    setAccount(acc);
    setRate(cdi);
    setBoxes(list.items);
  }, []);

  useEffect(() => {
    load().catch(setError);
  }, [load]);

  async function run(fn: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
      setAction(null);
      setCreating(false);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name')).trim();
    const goalText = String(form.get('goal') || '').trim();
    const goalCents = goalText ? parseToCents(goalText) : undefined;
    if (!name || goalCents === null) {
      setError(new Error('Informe um nome e, se quiser, uma meta válida (ex.: 5.000,00).'));
      return;
    }
    void run(() => api.createBox(name, goalCents));
  }

  function handleMove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action) return;
    const amountCents = parseToCents(String(new FormData(event.currentTarget).get('amount')));
    if (!amountCents) {
      setError(new Error('Informe um valor válido, por exemplo 150,00.'));
      return;
    }
    void run(() => api.moveBox(action.boxId, action.kind, amountCents));
  }

  if (!boxes || !account || !rate) {
    return error ? <ErrorMessage error={error} /> : <PageSkeleton cards={2} />;
  }

  const totalYield = boxes.reduce((sum, b) => sum + b.totalYieldCents, 0);

  return (
    <>
      <header className="page-head">
        <h1>Investimentos</h1>
        <span className="muted">Saldo disponível na conta: {formatCents(account.balanceCents)}</span>
      </header>

      <section className="card invest-summary" aria-label="Resumo dos investimentos">
        <span className="muted">Guardado nas caixinhas</span>
        <strong data-testid="total-saved">{formatCents(animatedTotal)}</strong>
        <span className="amount-in">+ {formatCents(totalYield)} de rendimento</span>
        <p className="rate-note">
          Rendem <b>{rate.percentOfCdi}% do CDI</b> ({percent.format(rate.cdiAnnualRate)}% ao ano)
          <span className="muted">
            {' · '}
            {rate.source === 'bcb'
              ? `taxa do Banco Central de ${rate.referenceDate}`
              : 'taxa de referência (Banco Central indisponível)'}
          </span>
        </p>
      </section>

      {error instanceof Error && !('code' in error) ? (
        <p className="alert alert-error" role="alert">
          {error.message}
        </p>
      ) : (
        <ErrorMessage error={error} />
      )}

      <section className="card">
        <div className="section-head">
          <h2>Minhas caixinhas</h2>
          {!creating && (
            <button className="secondary" onClick={() => setCreating(true)}>
              + Nova caixinha
            </button>
          )}
        </div>

        {creating && (
          <form className="inline-form" onSubmit={handleCreate} noValidate aria-label="Nova caixinha">
            <label>
              Nome
              <input name="name" maxLength={40} placeholder="Ex.: Viagem, Carro novo" autoFocus required />
            </label>
            <label>
              Meta (opcional, R$)
              <input name="goal" inputMode="decimal" placeholder="0,00" />
            </label>
            <div className="actions">
              <button type="submit" disabled={busy}>
                Criar caixinha
              </button>
              <button type="button" className="secondary" onClick={() => setCreating(false)}>
                Cancelar
              </button>
            </div>
          </form>
        )}

        {boxes.length === 0 && !creating && (
          <p className="muted">Você ainda não tem caixinhas. Crie uma para separar dinheiro e fazer ele render.</p>
        )}

        <ul className="boxes" aria-label="Caixinhas">
          {boxes.map((box) => {
            const progress = box.goalCents ? Math.min(100, (box.balanceCents / box.goalCents) * 100) : null;
            const open = action?.boxId === box.id ? action.kind : null;
            return (
              <li key={box.id} className="box">
                <div className="box-head">
                  <strong>{box.name}</strong>
                  <span className="box-balance">{formatCents(box.balanceCents)}</span>
                </div>
                <span className="amount-in small">+ {formatCents(box.totalYieldCents)} rendidos</span>

                {progress !== null && (
                  <div className="goal">
                    <div className="progress" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100} aria-label={`Meta de ${box.name}`}>
                      <div style={{ width: `${progress}%` }} />
                    </div>
                    <span className="muted small">
                      {Math.floor(progress)}% da meta de {formatCents(box.goalCents!)}
                    </span>
                  </div>
                )}

                {open ? (
                  <form className="inline-form" onSubmit={handleMove} noValidate>
                    <label>
                      {open === 'deposit' ? 'Quanto guardar? (R$)' : 'Quanto resgatar? (R$)'}
                      <input name="amount" inputMode="decimal" placeholder="0,00" autoFocus required />
                    </label>
                    <div className="actions">
                      <button type="submit" disabled={busy}>
                        {open === 'deposit' ? 'Guardar' : 'Resgatar'}
                      </button>
                      <button type="button" className="secondary" onClick={() => setAction(null)}>
                        Cancelar
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="actions">
                    <button onClick={() => setAction({ boxId: box.id, kind: 'deposit' })}>Guardar</button>
                    <button
                      className="secondary"
                      disabled={box.balanceCents === 0}
                      onClick={() => setAction({ boxId: box.id, kind: 'withdraw' })}
                    >
                      Resgatar
                    </button>
                    {box.balanceCents === 0 && (
                      <button
                        className="link-button"
                        onClick={() => {
                          if (confirm(`Apagar a caixinha "${box.name}"?`)) void run(() => api.deleteBox(box.id));
                        }}
                      >
                        Apagar
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
