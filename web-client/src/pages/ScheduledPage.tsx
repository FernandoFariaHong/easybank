import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ErrorMessage } from '../components/ErrorMessage';
import { Icon } from '../components/Icon';
import { ListSkeleton } from '../components/Skeleton';
import { api, type ScheduleInput, type Scheduled } from '../lib/api';
import { formatDay } from '../lib/labels';
import { parseToCents } from '../lib/money';
import { PinCanceled, usePin } from '../lib/pin';
import { Money } from '../lib/preferences';

const STATUS: Record<Scheduled['status'], string> = {
  scheduled: 'Agendado',
  done: 'Pago',
  failed: 'Não realizado',
  canceled: 'Cancelado',
};
const KIND: Record<Scheduled['kind'], string> = { pix: 'Pix', transfer: 'Transferência', boleto: 'Boleto' };

function tomorrow() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString('sv-SE');
}

export function ScheduledPage() {
  const { withPin } = usePin();
  const [items, setItems] = useState<Scheduled[] | null>(null);
  const [kind, setKind] = useState<Scheduled['kind']>('pix');
  const [error, setError] = useState<unknown>(null);
  const [listError, setListError] = useState<unknown>(null);
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => api.scheduled().then(setItems).catch(setListError);
  useEffect(() => {
    load();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const runOn = String(form.get('runOn'));
    const description = String(form.get('description') ?? '').trim() || undefined;
    setError(null);
    setDone('');
    let input: ScheduleInput;
    if (kind === 'boleto') {
      input = { kind, code: String(form.get('code')), runOn, description };
    } else {
      const amountCents = parseToCents(String(form.get('amount')));
      if (!amountCents) {
        setError(new Error('Informe um valor válido, por exemplo 150,00'));
        return;
      }
      const monthly = form.get('monthly') === 'on';
      const target = String(form.get('target')).trim();
      input =
        kind === 'pix'
          ? { kind, pixKey: target, amountCents, runOn, monthly, description }
          : { kind, toAccountNumber: target, amountCents, runOn, monthly, description };
    }
    setBusy(true);
    try {
      const created = await withPin('Confirme o agendamento', (pin) => api.schedule(input, pin));
      setDone(`Agendado para ${formatDay(created.runOn)}${created.monthly ? ', repetindo todo mês' : ''}.`);
      formEl.reset();
      load();
    } catch (e) {
      if (!(e instanceof PinCanceled)) setError(e);
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    await api.cancelScheduled(id).catch(setListError);
    load();
  }

  return (
    <>
      <header className="page-head">
        <h1>Agendamentos</h1>
        <Link className="text-link" to="/pix">
          Voltar à área Pix
        </Link>
      </header>

      <div className="pix-grid">
        <section className="card" aria-label="Novo agendamento">
          <h2>Agendar pagamento</h2>
          <div className="tabs" role="tablist" aria-label="Tipo de agendamento">
            {(['pix', 'transfer', 'boleto'] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)}>
                {KIND[k]}
              </button>
            ))}
          </div>
          <form className="stack" onSubmit={submit} key={kind}>
            {kind === 'boleto' ? (
              <label>
                Código do boleto
                <input name="code" inputMode="numeric" required placeholder="47 números" />
              </label>
            ) : (
              <>
                <label>
                  {kind === 'pix' ? 'Chave Pix (e-mail ou aleatória)' : 'Número da conta'}
                  <input name="target" required inputMode={kind === 'transfer' ? 'numeric' : undefined} />
                </label>
                <label>
                  Valor (R$)
                  <input name="amount" inputMode="decimal" placeholder="0,00" required />
                </label>
                <label className="check-row">
                  <input type="checkbox" name="monthly" /> Repetir todo mês
                </label>
              </>
            )}
            <label>
              Data
              <input name="runOn" type="date" min={tomorrow()} defaultValue={tomorrow()} required />
            </label>
            <label>
              Descrição (opcional)
              <input name="description" maxLength={60} />
            </label>
            <ErrorMessage error={error} />
            {done && <p className="alert alert-success" role="status">{done}</p>}
            <button type="submit" disabled={busy}>
              <Icon name="calendar" size={18} /> Agendar
            </button>
          </form>
        </section>

        <section className="card" aria-label="Meus agendamentos">
          <h2>Meus agendamentos</h2>
          <ErrorMessage error={listError} />
          {!items ? (
            <ListSkeleton rows={3} />
          ) : items.length === 0 ? (
            <p className="muted">Nada agendado. Agende contas do mês e Pix recorrentes, como aluguel ou mesada.</p>
          ) : (
            <ul className="key-list schedule-list">
              {items.map((s) => (
                <li key={s.id}>
                  <div className="stack" style={{ gap: 4, flex: 1 }}>
                    <b>
                      {KIND[s.kind]} · {s.targetName ?? s.target}
                    </b>
                    <span className="muted small">
                      {formatDay(s.runOn)}
                      {s.monthly ? ' · todo mês' : ''}
                      {s.lastError ? ` · ${s.lastError}` : ''}
                    </span>
                  </div>
                  <b>
                    <Money cents={s.amountCents} />
                  </b>
                  <span className={`badge sched-${s.status}`}>{STATUS[s.status]}</span>
                  {s.status === 'scheduled' && (
                    <button type="button" className="link-button" onClick={() => cancel(s.id)} aria-label={`Cancelar agendamento de ${s.targetName ?? s.target}`}>
                      Cancelar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
