import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { errorText } from '../components/ErrorMessage';
import { ApiError, api } from './api';
import { useAuth } from './auth';

type Action<T> = (pin: string) => Promise<T>;

interface PinRequest {
  title: string;
  run: Action<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

interface PinContextValue {
  /**
   * Pede a senha de transação e roda a ação com ela. Se a senha estiver errada,
   * pede de novo no mesmo diálogo; se o cliente ainda não criou, oferece criar.
   */
  withPin: <T>(title: string, action: Action<T>) => Promise<T>;
}

const PinContext = createContext<PinContextValue | null>(null);

export class PinCanceled extends Error {
  constructor() {
    super('Operação cancelada');
  }
}

export function PinProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<PinRequest | null>(null);
  const withPin = useCallback(
    <T,>(title: string, run: Action<T>) =>
      new Promise<T>((resolve, reject) => {
        setCurrent({ title, run, resolve: resolve as (v: unknown) => void, reject });
      }),
    [],
  );
  return (
    <PinContext.Provider value={{ withPin }}>
      {children}
      {current && <PinDialog request={current} onClose={() => setCurrent(null)} />}
    </PinContext.Provider>
  );
}

function PinDialog({ request, onClose }: { request: PinRequest; onClose: () => void }) {
  const { user, updateUser } = useAuth();
  const [mode, setMode] = useState<'enter' | 'create'>(user && !user.hasTransactionPin ? 'create' : 'enter');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function cancel() {
    request.reject(new PinCanceled());
    onClose();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'create') {
        const form = new FormData(event.currentTarget);
        await api.setPin(String(form.get('password')), pin);
        updateUser({ hasTransactionPin: true });
      }
      const result = await request.run(pin);
      request.resolve(result);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PIN_NOT_SET') {
        setMode('create');
      } else if (err instanceof ApiError && (err.code.startsWith('PIN_') || err.code === 'WRONG_PASSWORD')) {
        setError(err);
        setPin('');
      } else {
        // Erro da operação (saldo, limite...): a tela que pediu mostra
        request.reject(err);
        onClose();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="dialog" aria-labelledby="pin-title" onCancel={(e) => (e.preventDefault(), cancel())}>
      <form className="stack" onSubmit={submit}>
        <h2 id="pin-title">{mode === 'create' ? 'Crie sua senha de transação' : 'Senha de transação'}</h2>
        <p className="muted">
          {mode === 'create'
            ? 'Ela tem 4 números e será pedida em Pix, boletos, recargas e faturas. Confirme com sua senha de acesso.'
            : request.title}
        </p>
        {error ? (
          <p className="alert alert-error" role="alert">
            {errorText(error)}
          </p>
        ) : null}
        {mode === 'create' && (
          <label>
            Senha de acesso
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
        )}
        <label>
          {mode === 'create' ? 'Nova senha de transação' : 'Digite os 4 números'}
          <input
            className="pin-input"
            inputMode="numeric"
            autoComplete="off"
            type="password"
            pattern="\d{4}"
            maxLength={4}
            required
            autoFocus
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
          />
        </label>
        <div className="actions">
          <button type="submit" disabled={busy || pin.length !== 4}>
            {busy ? 'Confirmando...' : 'Confirmar'}
          </button>
          <button type="button" className="secondary" onClick={cancel}>
            Cancelar
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function usePin(): PinContextValue {
  const ctx = useContext(PinContext);
  if (!ctx) throw new Error('usePin precisa estar dentro de <PinProvider>');
  return ctx;
}
