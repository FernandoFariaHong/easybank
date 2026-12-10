export interface User {
  id: string;
  name: string;
  email: string;
  role: 'customer' | 'manager';
  hasTransactionPin: boolean;
}

export interface Profile extends User {
  customerSince: string;
  account: { branch: string; number: string; bankCode: string; bankName: string } | null;
  pixLimits: { dayCents: number; nightCents: number } | null;
}

export interface Account {
  id: string;
  number: string;
  balanceCents: number;
  status: 'active' | 'blocked';
}

export type StatementType = 'pix' | 'transfer' | 'boleto' | 'recharge' | 'card_invoice' | 'savings' | 'bonus' | 'refund';

export interface StatementItem {
  id: string;
  direction: 'in' | 'out';
  amountCents: number;
  type: StatementType;
  status: 'completed' | 'pending_review' | 'rejected';
  description: string | null;
  counterpart: { name: string; accountNumber: string };
  createdAt: string;
}

interface Party {
  name: string;
  accountNumber: string;
  branch: string;
  bank: string;
}

export interface Receipt extends StatementItem {
  authentication: string;
  transactionId: string | null;
  from: Party | null;
  to: Party | null;
  barcode: string | null;
}

export interface StatementFilters {
  limit?: number;
  offset?: number;
  from?: string;
  to?: string;
  direction?: 'in' | 'out';
  type?: StatementType[];
  q?: string;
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

export type InvoiceStatus = 'open' | 'closed' | 'paid' | 'overdue';

export interface Invoice {
  month: string;
  label: string;
  closingDate: string;
  dueDate: string;
  totalCents: number;
  paidCents: number;
  remainingCents: number;
  status: InvoiceStatus;
}

export interface CardSummary {
  last4: string;
  blocked: boolean;
  virtual: { last4: string; expiry: string } | null;
  usedCents: number;
  maxLimitCents: number;
  limitCents: number;
  availableCents: number;
  closingDay: number;
  dueDay: number;
  openMonth: string;
  invoices: Invoice[];
}

export interface Purchase {
  id: string;
  merchant: string;
  category: string;
  amountCents: number;
  purchasedAt: string;
  installment: { number: number; total: number } | null;
}

export interface InstallmentOption {
  count: number;
  installmentCents: number;
  totalCents: number;
  monthlyRate: number;
}

export interface VirtualCard {
  number: string;
  cvv: string;
  expiry: string;
  last4: string;
}

export interface PixKeys {
  holderName: string;
  keys: { id: string | null; kind: 'email' | 'random'; key: string }[];
}

export interface PixLimits {
  dayCents: number;
  nightCents: number;
  maxDayCents: number;
  maxNightCents: number;
}

export interface Contact {
  accountNumber: string;
  name: string;
  favorite: boolean;
  lastSentAt: string | null;
  times: number;
}

export interface BoletoPreview {
  bankCode: string;
  amountCents: number;
  dueDate: string | null;
  overdue: boolean;
}

export interface Scheduled {
  id: string;
  kind: 'pix' | 'transfer' | 'boleto';
  target: string;
  targetName: string | null;
  amountCents: number;
  description: string | null;
  runOn: string;
  monthly: boolean;
  status: 'scheduled' | 'done' | 'failed' | 'canceled';
  lastError: string | null;
  executedAt: string | null;
}

export type ScheduleInput =
  | { kind: 'pix'; pixKey: string; amountCents: number; description?: string; runOn: string; monthly: boolean }
  | { kind: 'transfer'; toAccountNumber: string; amountCents: number; description?: string; runOn: string; monthly: boolean }
  | { kind: 'boleto'; code: string; description?: string; runOn: string };

export interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  createdAt: string;
}

/** Erro vindo da API, com o código estável (ex.: INSUFFICIENT_FUNDS). */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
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

/** Base da API: em desenvolvimento o Vite repassa /api; em produção pode apontar para outro domínio. */
const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api';

interface RequestOptions extends RequestInit {
  /** Senha de transação, enviada no cabeçalho X-Transaction-Pin */
  pin?: string;
}

async function request<T>(path: string, { pin, ...options }: RequestOptions = {}): Promise<T> {
  const token = tokenStorage.get();
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(pin ? { 'X-Transaction-Pin': pin } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Não foi possível conectar ao servidor');
  }

  const body = response.status === 204 ? {} : await response.json().catch(() => ({}));
  const error = body.error ?? {};
  // Sessão vencida ou encerrada: limpa o token e volta para o login. Senha de transação errada não é sessão vencida.
  if (response.status === 401 && token && !String(error.code).startsWith('PIN_')) {
    tokenStorage.clear();
    window.location.assign('/login?sessao=encerrada');
  }
  if (!response.ok) {
    throw new ApiError(response.status, error.code ?? 'UNKNOWN', error.message ?? 'Erro inesperado', error.details);
  }
  return body as T;
}

const json = (method: string, data?: unknown, pin?: string): RequestOptions => ({
  method,
  ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  pin,
});

function statementQuery(f: StatementFilters): string {
  const params = new URLSearchParams();
  params.set('limit', String(f.limit ?? 20));
  params.set('offset', String(f.offset ?? 0));
  if (f.from) params.set('from', f.from);
  if (f.to) params.set('to', f.to);
  if (f.direction) params.set('direction', f.direction);
  if (f.type?.length) params.set('type', f.type.join(','));
  if (f.q) params.set('q', f.q);
  return params.toString();
}

export const api = {
  // Acesso
  login: (email: string, password: string) => request<{ user: User; token: string }>('/auth/login', json('POST', { email, password })),
  register: (input: { name: string; email: string; password: string; transactionPin: string }) =>
    request<{ user: User; token: string }>('/auth/register', json('POST', input)),
  refresh: () => request<{ user: User; token: string }>('/auth/refresh', json('POST')),
  forgotPassword: (email: string) => request<{ message: string }>('/auth/forgot-password', json('POST', { email })),
  resetPassword: (email: string, code: string, password: string) =>
    request<void>('/auth/reset-password', json('POST', { email, code, password })),
  demoMailbox: (email: string) =>
    request<{ id: string; subject: string; body: string; createdAt: string }[]>(`/auth/demo-mailbox?email=${encodeURIComponent(email)}`),
  profile: () => request<Profile>('/auth/me'),
  updateProfile: (name: string) => request<Profile>('/auth/me', json('PATCH', { name })),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ user: User; token: string }>('/auth/password', json('POST', { currentPassword, newPassword })),
  setPin: (password: string, pin: string) => request<void>('/auth/pin', json('PUT', { password, pin })),

  // Conta
  myAccount: () => request<Account>('/accounts/me'),
  statement: (filters: StatementFilters = {}) =>
    request<{ items: StatementItem[] }>(`/accounts/me/statement?${statementQuery(filters)}`),
  receipt: (id: string) => request<Receipt>(`/accounts/me/statement/${id}`),

  // Pix e transferências
  transfer: (
    input: { amountCents: number; toAccountNumber?: string; pixKey?: string; description?: string },
    idempotencyKey: string,
    pin: string,
  ) => request<Transaction>('/transfers', { ...json('POST', input, pin), headers: { 'Idempotency-Key': idempotencyKey } }),
  pixKeys: () => request<PixKeys>('/pix/keys'),
  createPixKey: () => request<PixKeys>('/pix/keys', json('POST')),
  deletePixKey: (id: string) => request<void>(`/pix/keys/${id}`, json('DELETE')),
  contacts: () => request<Contact[]>('/pix/contacts'),
  setFavorite: (accountNumber: string, favorite: boolean) =>
    request<void>(`/pix/favorites/${accountNumber}`, json(favorite ? 'PUT' : 'DELETE')),
  pixLimits: () => request<PixLimits>('/pix/limits'),
  setPixLimits: (dayCents: number, nightCents: number, pin?: string) =>
    request<PixLimits>('/pix/limits', json('PATCH', { dayCents, nightCents }, pin)),

  // Caixinhas
  savingsRate: () => request<CdiRate>('/savings/rate'),
  savings: () => request<{ items: SavingsBox[] }>('/savings'),
  createBox: (name: string, goalCents?: number) => request<SavingsBox>('/savings', json('POST', { name, goalCents })),
  moveBox: (id: string, kind: 'deposit' | 'withdraw', amountCents: number) =>
    request<SavingsBox>(`/savings/${id}/${kind}`, json('POST', { amountCents })),
  deleteBox: (id: string) => request<void>(`/savings/${id}`, json('DELETE')),

  // Cartão
  card: () => request<CardSummary>('/card'),
  updateCard: (input: { blocked?: boolean; limitCents?: number }) => request<CardSummary>('/card', json('PATCH', input)),
  createVirtualCard: (pin: string) => request<VirtualCard>('/card/virtual', json('POST', undefined, pin)),
  invoice: (month: string) => request<Invoice & { purchases: Purchase[] }>(`/card/invoices/${month}`),
  payInvoice: (month: string, amountCents: number, pin: string) =>
    request<Invoice>(`/card/invoices/${month}/pay`, json('POST', { amountCents }, pin)),
  installmentOptions: (month: string) => request<InstallmentOption[]>(`/card/invoices/${month}/installments`),
  payInInstallments: (month: string, count: number, pin: string) =>
    request<CardSummary>(`/card/invoices/${month}/installments`, json('POST', { count }, pin)),

  // Pagamentos
  exampleBoleto: () => request<{ code: string }>('/payments/boleto/example'),
  previewBoleto: (code: string) => request<BoletoPreview>('/payments/boleto/preview', json('POST', { code })),
  payBoleto: (code: string, description: string | undefined, pin: string) =>
    request<{ id: string; amountCents: number }>('/payments/boleto', json('POST', { code, description }, pin)),
  rechargeOptions: () => request<{ operators: string[]; amounts: number[] }>('/payments/recharge/options'),
  recharge: (operator: string, phone: string, amountCents: number, pin: string) =>
    request<{ id: string; amountCents: number }>('/payments/recharge', json('POST', { operator, phone, amountCents }, pin)),

  // Agendamentos
  scheduled: () => request<Scheduled[]>('/scheduled'),
  schedule: (input: ScheduleInput, pin: string) => request<Scheduled>('/scheduled', json('POST', input, pin)),
  cancelScheduled: (id: string) => request<void>(`/scheduled/${id}`, json('DELETE')),

  // Notificações
  notifications: () => request<{ unread: number; items: Notification[] }>('/notifications'),
  markNotificationsRead: () => request<void>('/notifications/read', json('POST', {})),
};
