import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ErrorMessage } from '../components/ErrorMessage';
import { Icon } from '../components/Icon';
import { PageSkeleton } from '../components/Skeleton';
import { api, type PixLimits, type Profile } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatCents, parseToCents } from '../lib/money';
import { PinCanceled, usePin } from '../lib/pin';
import { usePreferences } from '../lib/preferences';

const since = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

function useFormAction() {
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<string | void>) {
    setError(null);
    setDone('');
    setBusy(true);
    try {
      const message = await fn();
      if (message) setDone(message);
    } catch (e) {
      if (!(e instanceof PinCanceled)) setError(e);
    } finally {
      setBusy(false);
    }
  }
  return { error, done, busy, run };
}

export function ProfilePage() {
  const { logout, replaceSession, updateUser, user } = useAuth();
  const { withPin } = usePin();
  const { theme, toggleTheme, hideValues, toggleHideValues } = usePreferences();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [limits, setLimits] = useState<PixLimits | null>(null);
  const [error, setError] = useState<unknown>(null);
  const nameForm = useFormAction();
  const passwordForm = useFormAction();
  const pinForm = useFormAction();
  const limitsForm = useFormAction();

  useEffect(() => {
    Promise.all([api.profile(), api.pixLimits()])
      .then(([p, l]) => {
        setProfile(p);
        setLimits(l);
      })
      .catch(setError);
  }, []);

  if (error) return <ErrorMessage error={error} />;
  if (!profile || !limits) return <PageSkeleton cards={3} />;

  return (
    <>
      <header className="page-head">
        <h1>Perfil</h1>
        <span className="muted">Cliente desde {since.format(new Date(profile.customerSince))}</span>
      </header>

      <div className="profile-grid">
        <section className="card" aria-label="Meus dados">
          <h2>Meus dados</h2>
          <dl className="receipt-rows">
            <div>
              <dt>E-mail</dt>
              <dd>{profile.email}</dd>
            </div>
            {profile.account && (
              <>
                <div>
                  <dt>Banco</dt>
                  <dd>{profile.account.bankCode} · {profile.account.bankName}</dd>
                </div>
                <div>
                  <dt>Agência e conta</dt>
                  <dd data-testid="profile-account">
                    {profile.account.branch} · {profile.account.number}
                  </dd>
                </div>
              </>
            )}
          </dl>
          <form
            className="stack"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get('name'));
              nameForm.run(async () => {
                const p = await api.updateProfile(name);
                setProfile(p);
                updateUser({ name: p.name });
                return 'Nome atualizado.';
              });
            }}
          >
            <label>
              Nome
              <input name="name" defaultValue={profile.name} required minLength={2} maxLength={120} autoComplete="name" />
            </label>
            <ErrorMessage error={nameForm.error} />
            {nameForm.done && <p className="alert alert-success" role="status">{nameForm.done}</p>}
            <button type="submit" className="secondary" disabled={nameForm.busy}>
              Salvar nome
            </button>
          </form>
        </section>

        <section className="card" aria-label="Preferências">
          <h2>Preferências</h2>
          <label className="switch-row">
            <span>
              Tema escuro
              <small className="muted">Mais confortável à noite</small>
            </span>
            <input type="checkbox" role="switch" checked={theme === 'dark'} onChange={toggleTheme} />
          </label>
          <label className="switch-row">
            <span>
              Esconder valores
              <small className="muted">Para usar o app em lugares públicos</small>
            </span>
            <input type="checkbox" role="switch" checked={hideValues} onChange={toggleHideValues} />
          </label>
        </section>

        <section className="card" aria-label="Limites de Pix">
          <h2>Limites de Pix e transferências</h2>
          <p className="muted small">Por período, como define o Banco Central. Reduzir vale na hora; aumentar pede a senha de transação.</p>
          <form
            className="stack"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const day = parseToCents(String(form.get('day')));
              const night = parseToCents(String(form.get('night')));
              limitsForm.run(async () => {
                if (day === null || night === null) throw new Error('Valor inválido');
                const increase = day > limits.dayCents || night > limits.nightCents;
                const updated = increase
                  ? await withPin('Confirme o aumento dos limites', (pin) => api.setPixLimits(day, night, pin))
                  : await api.setPixLimits(day, night);
                setLimits(updated);
                return 'Limites atualizados.';
              });
            }}
          >
            <label>
              Diurno (6h às 20h)
              <input name="day" inputMode="decimal" defaultValue={formatCents(limits.dayCents).replace(/^R\$\s/, '')} required />
              <small className="muted">Até {formatCents(limits.maxDayCents)}</small>
            </label>
            <label>
              Noturno (20h às 6h)
              <input name="night" inputMode="decimal" defaultValue={formatCents(limits.nightCents).replace(/^R\$\s/, '')} required />
              <small className="muted">Até {formatCents(limits.maxNightCents)}</small>
            </label>
            <ErrorMessage error={limitsForm.error} />
            {limitsForm.done && <p className="alert alert-success" role="status">{limitsForm.done}</p>}
            <button type="submit" className="secondary" disabled={limitsForm.busy}>
              Salvar limites
            </button>
          </form>
        </section>

        <section className="card" aria-label="Segurança">
          <h2>Segurança</h2>
          <form
            className="stack"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const formEl = e.currentTarget;
              const form = new FormData(formEl);
              passwordForm.run(async () => {
                const { token, user: u } = await api.changePassword(String(form.get('current')), String(form.get('next')));
                replaceSession(token, u);
                formEl.reset();
                return 'Senha alterada. Outros aparelhos conectados foram desconectados.';
              });
            }}
          >
            <h3>Senha de acesso</h3>
            <label>
              Senha atual
              <input name="current" type="password" autoComplete="current-password" required />
            </label>
            <label>
              Nova senha
              <input name="next" type="password" autoComplete="new-password" required minLength={8} />
            </label>
            <ErrorMessage error={passwordForm.error} />
            {passwordForm.done && <p className="alert alert-success" role="status">{passwordForm.done}</p>}
            <button type="submit" className="secondary" disabled={passwordForm.busy}>
              Trocar senha
            </button>
          </form>

          <form
            className="stack"
            onSubmit={(e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const formEl = e.currentTarget;
              const form = new FormData(formEl);
              pinForm.run(async () => {
                await api.setPin(String(form.get('password')), String(form.get('pin')));
                updateUser({ hasTransactionPin: true });
                formEl.reset();
                return 'Senha de transação salva.';
              });
            }}
          >
            <h3>Senha de transação {user?.hasTransactionPin ? <span className="badge status-paid">Ativa</span> : <span className="badge status-closed">Não criada</span>}</h3>
            <label>
              Senha de acesso
              <input name="password" type="password" autoComplete="current-password" required />
            </label>
            <label>
              Nova senha de transação (4 números)
              <input name="pin" type="password" inputMode="numeric" pattern="\d{4}" maxLength={4} required autoComplete="off" />
            </label>
            <ErrorMessage error={pinForm.error} />
            {pinForm.done && <p className="alert alert-success" role="status">{pinForm.done}</p>}
            <button type="submit" className="secondary" disabled={pinForm.busy}>
              {user?.hasTransactionPin ? 'Trocar senha de transação' : 'Criar senha de transação'}
            </button>
          </form>
        </section>
      </div>

      <button
        type="button"
        className="danger-outline"
        onClick={() => {
          logout();
          navigate('/login');
        }}
      >
        <Icon name="logout" size={18} /> Sair da conta
      </button>
    </>
  );
}
