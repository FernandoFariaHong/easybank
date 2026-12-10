import type { ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../lib/auth';
import { Icon, type IconName } from './Icon';

const NAV: { to: string; label: string; icon: IconName; end?: boolean }[] = [
  { to: '/', label: 'Início', icon: 'home', end: true },
  { to: '/transferir', label: 'Transferir', icon: 'send' },
  { to: '/investimentos', label: 'Investimentos', icon: 'box' },
];

export function Layout({ children }: { children: ReactNode }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <div className="app">
      <aside className="sidebar">
        <span className="brand">EasyBank</span>
        <nav aria-label="Principal">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}>
              <Icon name={item.icon} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <button
          className="logout"
          onClick={() => {
            logout();
            navigate('/login');
          }}
        >
          <Icon name="logout" />
          <span>Sair</span>
        </button>
      </aside>
      {/* key muda a cada página: a animação de entrada roda de novo ao trocar de aba */}
      <main className="content" key={location.pathname}>
        {children}
      </main>
    </div>
  );
}
