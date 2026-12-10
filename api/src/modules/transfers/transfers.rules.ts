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

export type PixPeriodKind = 'day' | 'night';

/**
 * Período de limite do Pix no horário de Brasília (UTC-3, sem horário de verão):
 * diurno das 6h às 20h, noturno das 20h às 6h. Devolve o início do período atual.
 */
export function pixPeriod(now: Date): { kind: PixPeriodKind; start: Date } {
  const OFFSET_MS = 3 * 60 * 60 * 1000;
  const local = new Date(now.getTime() - OFFSET_MS); // relógio de Brasília em campos UTC
  const hour = local.getUTCHours();
  const startLocal = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  let kind: PixPeriodKind;
  if (hour >= 6 && hour < 20) {
    kind = 'day';
    startLocal.setUTCHours(6);
  } else {
    kind = 'night';
    if (hour < 6) startLocal.setUTCDate(startLocal.getUTCDate() - 1);
    startLocal.setUTCHours(20);
  }
  return { kind, start: new Date(startLocal.getTime() + OFFSET_MS) };
}

export function assertWithinLimit(account: Account, kind: PixPeriodKind, usedCents: number, amountCents: number): void {
  const limit = kind === 'day' ? account.pix_day_limit_cents : account.pix_night_limit_cents;
  if (usedCents + amountCents > limit) {
    throw Errors.limitExceeded(kind, Math.max(0, limit - usedCents));
  }
}
