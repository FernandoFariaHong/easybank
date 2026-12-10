import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { BackToSite } from '../components/BackToSite';
import { ErrorMessage } from '../components/ErrorMessage';
import { useAuth } from '../lib/auth';

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setLoading(true);
    try {
      await register({
        name: String(form.get('name')),
        email: String(form.get('email')),
        password: String(form.get('password')),
        transactionPin: String(form.get('pin')),
      });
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
        <h2>Abrir conta</h2>
        <ErrorMessage error={error} />
        <label>
          Nome completo
          <input name="name" autoComplete="name" required minLength={2} />
        </label>
        <label>
          E-mail
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          Senha
          <input name="password" type="password" autoComplete="new-password" required minLength={8} />
          <small className="muted">Mínimo de 8 caracteres, com letras e números.</small>
        </label>
        <label>
          Senha de transação
          <input
            name="pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            pattern="\d{4}"
            maxLength={4}
            required
            onInput={(e) => (e.currentTarget.value = e.currentTarget.value.replace(/\D/g, ''))}
          />
          <small className="muted">4 números. Será pedida em Pix, boletos e pagamentos.</small>
        </label>
        <button type="submit" disabled={loading}>
          {loading ? 'Criando conta...' : 'Criar conta'}
        </button>
        <p className="muted">
          Já tem conta? <Link to="/login">Entrar</Link>
        </p>
      </form>
    </div>
  );
}
