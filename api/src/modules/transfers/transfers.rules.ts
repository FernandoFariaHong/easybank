import { Errors } from '../../errors/AppError.js';
import type { Account } from '../accounts/accounts.repository.js';

export type TransferStatus = 'completed' | 'pending_review';

/** Regras puras (sem banco), fáceis de testar com testes unitários. */
export function decideStatus(riskScore: number, threshold: number): TransferStatus {
  return riskScore >= threshold ? 'pending_review' : 'completed';
}

export function assertCanTransfer(from: Account, to: Account, amountCents: number): void {
  if (from.id === to.id) throw Errors.sameAccount();
  if (from.status !== 'active' || to.status !== 'active') throw Errors.accountBlocked();
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw Errors.validation({ amountCents: ['Valor inválido'] });
  if (from.balance_cents < amountCents) throw Errors.insufficientFunds();
}
