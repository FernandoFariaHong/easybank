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
