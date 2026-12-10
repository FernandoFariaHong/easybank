import { createContext, useContext, useState, type ReactNode } from 'react';
import { api, tokenStorage } from './api';

interface AuthContextValue {
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Token na sessionStorage: some ao fechar a aba (mais seguro para um app bancário)
  const [isAuthenticated, setAuthenticated] = useState(() => Boolean(tokenStorage.get()));

  const value: AuthContextValue = {
    isAuthenticated,
    async login(email, password) {
      const { token } = await api.login(email, password);
      tokenStorage.set(token);
      setAuthenticated(true);
    },
    async register(name, email, password) {
      const { token } = await api.register(name, email, password);
      tokenStorage.set(token);
      setAuthenticated(true);
    },
    logout() {
      tokenStorage.clear();
      setAuthenticated(false);
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth precisa estar dentro de <AuthProvider>');
  return ctx;
}
