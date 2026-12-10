import type { ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router';
import { useAuth } from '../lib/auth';

export function Layout({ children }: { children: ReactNode }) {
  const { logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">EasyBank</span>
        <nav aria-label="Principal">
          <NavLink to="/" end>
            Início
          </NavLink>
          <NavLink to="/transferir">Transferir</NavLink>
        </nav>
        <button
          className="link-button"
          onClick={() => {
            logout();
            navigate('/login');
          }}
        >
          Sair
        </button>
      </header>
      <main className="content">{children}</main>
    </div>
  );
}
