import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { BackToSite } from '../components/BackToSite';
import { ErrorMessage } from '../components/ErrorMessage';
import { useAuth } from '../lib/auth';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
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
        <h2>Bem vindo de Volta</h2>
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
        <p className="muted">
          Ainda não tem conta? <Link to="/cadastro">Abrir conta</Link>
        </p>
      </form>
    </div>
  );
}
