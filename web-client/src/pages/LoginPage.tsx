import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { BackToSite } from '../components/BackToSite';
import { ErrorMessage } from '../components/ErrorMessage';
import { useAuth } from '../lib/auth';

const SESSION_NOTICE: Record<string, string> = {
  inatividade: 'Por segurança, encerramos sua sessão depois de 10 minutos sem uso.',
  encerrada: 'Sua sessão terminou. Entre de novo para continuar.',
  senha: 'Senha redefinida. Entre com a nova senha.',
};

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const notice = SESSION_NOTICE[params.get('sessao') ?? ''];
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setLoading(true);
    try {
      await login(String(form.get('email')), String(form.get('password')));
      navigate('/');
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <BackToSite />
      <form className="card auth-card" onSubmit={handleSubmit}>
        <h1 className="brand">EasyBank</h1>
        <h2>Bem-vindo de volta</h2>
        {notice && !error && (
          <p className="alert alert-warning" role="status">
            {notice}
          </p>
        )}
        <ErrorMessage error={error} />
        <label>
          E-mail
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          Senha
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        <button type="submit" disabled={loading}>
          {loading ? 'Entrando...' : 'Entrar'}
        </button>
        <p className="muted auth-links">
          <Link to="/recuperar-senha">Esqueci minha senha</Link>
          <span>
            Ainda não tem conta? <Link to="/cadastro">Abrir conta</Link>
          </span>
        </p>
      </form>
    </div>
  );
}
