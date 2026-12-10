import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, tokenStorage, type User } from './api';

interface AuthContextValue {
  isAuthenticated: boolean;
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  register: (input: { name: string; email: string; password: string; transactionPin: string }) => Promise<void>;
  /** Guarda o token novo depois de trocar a senha (as outras sessões caem) */
  replaceSession: (token: string, user: User) => void;
  updateUser: (patch: Partial<User>) => void;
  logout: (reason?: 'inatividade') => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const USER_KEY = 'easybank.user';

/** Sem uso por 10 minutos, a sessão é encerrada. Enquanto o cliente usa, o token é renovado. */
const IDLE_LIMIT_MS = 10 * 60_000;
const REFRESH_EVERY_MS = 8 * 60_000;

function readUser(): User | null {
  try {
    return JSON.parse(sessionStorage.getItem(USER_KEY) ?? 'null');
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Token na sessionStorage: some ao fechar a aba (mais seguro para um app bancário)
  const [isAuthenticated, setAuthenticated] = useState(() => Boolean(tokenStorage.get()));
  const [user, setUser] = useState<User | null>(readUser);
  const lastActivity = useRef(Date.now());

  const save = useCallback((token: string, next: User) => {
    tokenStorage.set(token);
    sessionStorage.setItem(USER_KEY, JSON.stringify(next));
    setUser(next);
    setAuthenticated(true);
  }, []);

  const logout = useCallback((reason?: 'inatividade') => {
    tokenStorage.clear();
    sessionStorage.removeItem(USER_KEY);
    setUser(null);
    setAuthenticated(false);
    if (reason) window.location.assign(`/login?sessao=${reason}`);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    const touch = () => {
      lastActivity.current = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const idleTimer = window.setInterval(() => {
      if (Date.now() - lastActivity.current > IDLE_LIMIT_MS) logout('inatividade');
    }, 30_000);
    const refreshTimer = window.setInterval(() => {
      if (Date.now() - lastActivity.current < REFRESH_EVERY_MS) {
        api.refresh().then(({ token, user: u }) => save(token, u)).catch(() => undefined);
      }
    }, REFRESH_EVERY_MS);
    // Dados do usuário atualizados (nome, senha de transação)
    api.refresh().then(({ token, user: u }) => save(token, u)).catch(() => undefined);
    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      window.clearInterval(idleTimer);
      window.clearInterval(refreshTimer);
    };
  }, [isAuthenticated, logout, save]);

  const value: AuthContextValue = {
    isAuthenticated,
    user,
    async login(email, password) {
      const { token, user: u } = await api.login(email, password);
      save(token, u);
    },
    async register(input) {
      const { token, user: u } = await api.register(input);
      save(token, u);
    },
    replaceSession: save,
    updateUser(patch) {
      setUser((current) => {
        if (!current) return current;
        const next = { ...current, ...patch };
        sessionStorage.setItem(USER_KEY, JSON.stringify(next));
        return next;
      });
    },
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth precisa estar dentro de <AuthProvider>');
  return ctx;
}
