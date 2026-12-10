import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { api, type Notification } from '../lib/api';
import { useAuth } from '../lib/auth';
import { usePreferences } from '../lib/preferences';
import { Icon, type IconName } from './Icon';

const NAV: { to: string; label: string; icon: IconName; end?: boolean; desktopOnly?: boolean }[] = [
  { to: '/', label: 'Início', icon: 'home', end: true },
  { to: '/pix', label: 'Pix', icon: 'pix' },
  { to: '/cartao', label: 'Cartão', icon: 'card' },
  { to: '/pagar', label: 'Pagar', icon: 'barcode' },
  { to: '/investimentos', label: 'Investimentos', icon: 'box', desktopOnly: true },
  { to: '/extrato', label: 'Extrato', icon: 'receipt', desktopOnly: true },
  { to: '/perfil', label: 'Perfil', icon: 'user' },
];

const timeAgo = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
function ago(iso: string) {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (Math.abs(minutes) < 60) return timeAgo.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return timeAgo.format(hours, 'hour');
  return timeAgo.format(Math.round(hours / 24), 'day');
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

function Notifications() {
  const [data, setData] = useState<{ unread: number; items: Notification[] }>({ unread: 0, items: [] });
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const load = () => api.notifications().then(setData).catch(() => undefined);
    load();
    const timer = window.setInterval(load, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  function toggle() {
    setOpen((o) => !o);
    if (!open && data.unread > 0) {
      api.markNotificationsRead().catch(() => undefined);
      setData((d) => ({ ...d, unread: 0 }));
    }
  }

  return (
    <div className="notif" ref={box}>
      <button
        type="button"
        className="icon-button"
        aria-label={data.unread ? `Notificações: ${data.unread} novas` : 'Notificações'}
        aria-expanded={open}
        onClick={toggle}
      >
        <Icon name="bell" />
        {data.unread > 0 && <span className="notif-count">{data.unread}</span>}
      </button>
      {open && (
        <div className="notif-panel" role="region" aria-label="Lista de notificações">
          <strong>Notificações</strong>
          {data.items.length === 0 ? (
            <p className="muted">Nada por aqui ainda.</p>
          ) : (
            <ul>
              {data.items.map((n) => (
                <li key={n.id} className={n.read ? undefined : 'is-new'}>
                  {n.link ? (
                    <Link to={n.link} onClick={() => setOpen(false)}>
                      <b>{n.title}</b>
                      <span>{n.body}</span>
                    </Link>
                  ) : (
                    <div>
                      <b>{n.title}</b>
                      <span>{n.body}</span>
                    </div>
                  )}
                  <small className="muted">{ago(n.createdAt)}</small>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { logout, user } = useAuth();
  const { theme, toggleTheme, hideValues, toggleHideValues } = usePreferences();
  const navigate = useNavigate();
  const location = useLocation();
  const firstName = user?.name.split(' ')[0];

  return (
    <div className="app">
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>
      <aside className="sidebar">
        <span className="brand">EasyBank</span>
        <nav aria-label="Principal">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              // Transferir e agendamentos fazem parte da área Pix; comprovante, do extrato
              className={({ isActive }) =>
                [
                  isActive ||
                  (item.to === '/pix' && ['/transferir', '/agendamentos'].includes(location.pathname)) ||
                  (item.to === '/extrato' && location.pathname.startsWith('/comprovante'))
                    ? 'active'
                    : '',
                  item.desktopOnly ? 'desktop-only' : '',
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
            >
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
      <div className="main-col">
        <header className="topbar">
          <span className="greeting">
            {greeting()}
            {firstName ? `, ${firstName}` : ''}
          </span>
          <div className="topbar-actions">
            <button
              type="button"
              className="icon-button"
              aria-pressed={hideValues}
              aria-label={hideValues ? 'Mostrar valores' : 'Esconder valores'}
              title={hideValues ? 'Mostrar valores' : 'Esconder valores'}
              onClick={toggleHideValues}
            >
              <Icon name={hideValues ? 'eyeOff' : 'eye'} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'}
              title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
              onClick={toggleTheme}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
            </button>
            <Notifications />
          </div>
        </header>
        {/* key muda a cada página: a animação de entrada roda de novo ao trocar de aba */}
        <main className="content" id="conteudo" key={location.pathname}>
          {children}
        </main>
      </div>
    </div>
  );
}
