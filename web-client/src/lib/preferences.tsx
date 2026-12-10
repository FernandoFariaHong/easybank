import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { formatCents } from './money';

type Theme = 'light' | 'dark';

interface Preferences {
  theme: Theme;
  toggleTheme: () => void;
  /** Esconde os valores na tela (para usar o app em público) */
  hideValues: boolean;
  toggleHideValues: () => void;
}

const PreferencesContext = createContext<Preferences | null>(null);

function initialTheme(): Theme {
  const saved = localStorage.getItem('easybank.theme');
  if (saved === 'light' || saved === 'dark') return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [hideValues, setHideValues] = useState(() => localStorage.getItem('easybank.hideValues') === 'true');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#14100c' : '#1c1611');
    localStorage.setItem('easybank.theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem('easybank.hideValues', String(hideValues));
  }, [hideValues]);

  return (
    <PreferencesContext.Provider
      value={{
        theme,
        toggleTheme: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')),
        hideValues,
        toggleHideValues: () => setHideValues((h) => !h),
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): Preferences {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error('usePreferences precisa estar dentro de <PreferencesProvider>');
  return ctx;
}

/** Valor em reais que respeita o "esconder valores". */
export function Money({ cents, sign }: { cents: number; sign?: '+' | '−' }) {
  const { hideValues } = usePreferences();
  if (hideValues) {
    return (
      <span className="hidden-value" aria-label="Valor oculto">
        R$ ••••
      </span>
    );
  }
  return (
    <>
      {sign ? `${sign} ` : ''}
      {formatCents(cents)}
    </>
  );
}
