import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { BackToSite } from '../components/BackToSite';
import { ErrorMessage } from '../components/ErrorMessage';
import { api } from '../lib/api';

type Mail = { id: string; subject: string; body: string; createdAt: string };

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [mail, setMail] = useState<Mail[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  async function sendCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api.forgotPassword(email);
      setStep('code');
      // Demonstração: o "e-mail" chega numa caixa de entrada simulada
      setMail(await api.demoMailbox(email).catch(() => null));
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  async function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setLoading(true);
    try {
      await api.resetPassword(email, String(form.get('code')), String(form.get('password')));
      navigate('/login?sessao=senha');
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <BackToSite />
      <div className="auth-stack">
        {step === 'email' ? (
          <form className="card auth-card" onSubmit={sendCode}>
            <h1 className="brand">EasyBank</h1>
            <h2>Redefinir senha</h2>
            <p className="muted">Enviamos um código de 6 números para o e-mail da sua conta.</p>
            <ErrorMessage error={error} />
            <label>
              E-mail
              <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button type="submit" disabled={loading}>
              {loading ? 'Enviando...' : 'Enviar código'}
            </button>
            <p className="muted">
              Lembrou? <Link to="/login">Voltar para o login</Link>
            </p>
          </form>
        ) : (
          <form className="card auth-card" onSubmit={reset}>
            <h1 className="brand">EasyBank</h1>
            <h2>Digite o código</h2>
            <p className="muted">Se {email} estiver cadastrado, o código chegou lá. Ele vale por 15 minutos.</p>
            <ErrorMessage error={error} />
            <label>
              Código
              <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required />
            </label>
            <label>
              Nova senha
              <input name="password" type="password" autoComplete="new-password" required minLength={8} />
              <small className="muted">Mínimo de 8 caracteres, com letras e números.</small>
            </label>
            <button type="submit" disabled={loading}>
              {loading ? 'Salvando...' : 'Salvar nova senha'}
            </button>
            <button type="button" className="link-button" onClick={() => setStep('email')}>
              Usar outro e-mail
            </button>
          </form>
        )}
        {step === 'code' && mail && (
          <aside className="card demo-mailbox" aria-label="Caixa de entrada de demonstração">
            <span className="badge status-open">Caixa de entrada de demonstração</span>
            <p className="muted small">Este projeto não envia e-mails de verdade. O que seria enviado aparece aqui.</p>
            {mail.length === 0 ? (
              <p className="muted">Nenhum e-mail para este endereço.</p>
            ) : (
              <article>
                <b>{mail[0].subject}</b>
                <p>{mail[0].body}</p>
              </article>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
