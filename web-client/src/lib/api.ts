export interface User {
  id: string;
  name: string;
  email: string;
  role: 'customer' | 'manager';
}

export interface Account {
  id: string;
  number: string;
  balanceCents: number;
  status: 'active' | 'blocked';
}

export interface StatementItem {
  id: string;
  direction: 'in' | 'out';
  amountCents: number;
  type: 'transfer' | 'pix';
  status: 'completed' | 'pending_review' | 'rejected';
  description: string | null;
  counterpart: { name: string; accountNumber: string };
  createdAt: string;
}

export interface Transaction {
  id: string;
  amountCents: number;
  status: 'completed' | 'pending_review' | 'rejected';
  riskScore: number | null;
}

export interface SavingsBox {
  id: string;
  name: string;
  goalCents: number | null;
  balanceCents: number;
  totalYieldCents: number;
  createdAt: string;
}

export interface CdiRate {
  cdiAnnualRate: number;
  referenceDate: string | null;
  source: 'bcb' | 'fallback';
  percentOfCdi: number;
}

/** Erro vindo da API, com o código estável (ex.: INSUFFICIENT_FUNDS). */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, string[]>,
  ) {
    super(message);
  }
}

const TOKEN_KEY = 'easybank.token';
export const tokenStorage = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (token: string) => sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = tokenStorage.get();
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Não foi possível conectar ao servidor');
  }

  const body = await response.json().catch(() => ({}));
  if (response.status === 401 && token) {
    // Sessão vencida: limpa o token e volta para o login em vez de mostrar erro na tela
    tokenStorage.clear();
    window.location.assign('/login');
  }
  if (!response.ok) {
    const error = body.error ?? {};
    throw new ApiError(response.status, error.code ?? 'UNKNOWN', error.message ?? 'Erro inesperado', error.details);
  }
  return body as T;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ user: User; token: string }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  register: (name: string, email: string, password: string) =>
    request<{ user: User; token: string }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    }),
  myAccount: () => request<Account>('/accounts/me'),
  statement: (limit = 20, offset = 0) =>
    request<{ items: StatementItem[] }>(`/accounts/me/statement?limit=${limit}&offset=${offset}`),
  transfer: (
    input: { amountCents: number; toAccountNumber?: string; pixKey?: string; description?: string },
    idempotencyKey: string,
  ) =>
    request<Transaction>('/transfers', {
      method: 'POST',
      body: JSON.stringify(input),
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  savingsRate: () => request<CdiRate>('/savings/rate'),
  savings: () => request<{ items: SavingsBox[] }>('/savings'),
  createBox: (name: string, goalCents?: number) =>
    request<SavingsBox>('/savings', { method: 'POST', body: JSON.stringify({ name, goalCents }) }),
  moveBox: (id: string, kind: 'deposit' | 'withdraw', amountCents: number) =>
    request<SavingsBox>(`/savings/${id}/${kind}`, { method: 'POST', body: JSON.stringify({ amountCents }) }),
  deleteBox: (id: string) => request<void>(`/savings/${id}`, { method: 'DELETE' }),
};
