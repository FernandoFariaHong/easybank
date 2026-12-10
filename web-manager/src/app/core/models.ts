export type TransactionStatus = 'completed' | 'pending_review' | 'rejected';

export interface Party {
  name: string;
  accountNumber: string;
}

export interface ManagerTransaction {
  id: string;
  amountCents: number;
  type: 'transfer' | 'pix';
  status: TransactionStatus;
  riskScore: number | null;
  riskReasons: string[];
  description: string | null;
  createdAt: string;
  from: Party;
  to: Party;
}

export interface Customer {
  id: string;
  name: string;
  email: string;
  account: { id: string; number: string; balanceCents: number; status: 'active' | 'blocked' };
}

export interface ApiErrorBody {
  error?: { code?: string; message?: string };
}

/** Rótulos em português para os motivos devolvidos pelo antifraude. */
export const RISK_REASON_LABEL: Record<string, string> = {
  OUT_OF_PATTERN_AMOUNT: 'Valor fora do padrão',
  FIRST_TRANSFER_HIGH_AMOUNT: 'Primeira transferência alta',
  HIGH_FREQUENCY: 'Muitas transferências seguidas',
  LARGE_AMOUNT: 'Valor alto',
  UNUSUAL_HOUR: 'Horário incomum',
  NEW_RECIPIENT: 'Destinatário novo',
  ANTIFRAUD_UNAVAILABLE: 'Antifraude indisponível',
};

export interface Overview {
  customers: number;
  blockedAccounts: number;
  depositsCents: number;
  savingsCents: number;
  pendingReviews: number;
  pendingCents: number;
  transfers24h: number;
  bills24h: number;
  cardOutstandingCents: number;
  scheduled: number;
}

export interface LedgerCheck {
  ok: boolean;
  accounts: number;
  journals: number;
  lines: number;
  sumOfAllLinesCents: number | string;
  mismatches: { accountId: string; number: string; balanceCents: number; ledgerCents: number }[];
}

export interface AuditEntry {
  id: string;
  actor: { id: string; name: string | null; role: string } | null;
  action: string;
  target: { type: string; id: string } | null;
  metadata: Record<string, unknown> | null;
  ip: string | null;
  requestId: string | null;
  createdAt: string;
}
