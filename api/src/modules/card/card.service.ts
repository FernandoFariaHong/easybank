import { randomInt } from 'node:crypto';
import type pg from 'pg';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError, Errors } from '../../errors/AppError.js';
import * as accounts from '../accounts/accounts.repository.js';
import { audit } from '../audit/audit.js';
import * as ledger from '../ledger/ledger.js';
import { notify } from '../notifications/notifications.js';
import { todayInSaoPaulo } from '../savings/savings.rules.js';
import { closingDate, dueDate, invoiceMonthFor, invoiceStatus } from './card.rules.js';

interface Card {
  id: string;
  last4: string;
  limit_cents: number;
  max_limit_cents: number;
  closing_day: number;
  due_day: number;
  blocked: boolean;
  virtual_last4: string | null;
  virtual_expiry: string | null;
}

const CARD_COLUMNS = 'id, last4, limit_cents, max_limit_cents, closing_day, due_day, blocked, virtual_last4, virtual_expiry';
/** Juros do parcelamento de fatura (demonstração): 2,99% ao mês */
export const INSTALLMENT_MONTHLY_RATE = 0.0299;

/** Valores de um cartão novo (dados de demonstração). */
export const DEFAULT_CARD = { limitCents: 200_000, closingDay: 3, dueDay: 10 };

export const CardErrors = {
  invoiceAlreadyPaid: () => new AppError(409, 'INVOICE_ALREADY_PAID', 'Esta fatura já está paga'),
  amountAboveInvoice: () => new AppError(422, 'AMOUNT_ABOVE_INVOICE', 'Valor maior que o que falta pagar da fatura'),
  cardBlocked: () => new AppError(422, 'CARD_BLOCKED', 'Cartão bloqueado. Desbloqueie para continuar.'),
  limitOutOfRange: (minCents: number, maxCents: number) =>
    new AppError(422, 'LIMIT_OUT_OF_RANGE', 'Limite fora do permitido para este cartão', { minCents, maxCents }),
  invoiceNotClosed: () => new AppError(422, 'INVOICE_NOT_CLOSED', 'Só dá para parcelar uma fatura fechada'),
};

const monthFormat = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric', timeZone: 'UTC' });
/** '2026-12-01' → 'Dez/2026' */
function monthLabel(month: string): string {
  const text = monthFormat.format(new Date(`${month}T00:00:00Z`)).replace('.', '').replace(' de ', '/');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Garante que a conta tem cartão e devolve ele (trava a linha se `lock`). */
export async function ensureCard(db: pg.PoolClient | pg.Pool, accountId: string, lock = false): Promise<Card> {
  await db.query(
    `INSERT INTO credit_cards (account_id, last4, limit_cents, max_limit_cents, closing_day, due_day)
     VALUES ($1, $2, $3, $3, $4, $5) ON CONFLICT (account_id) DO NOTHING`,
    [accountId, String(randomInt(0, 10_000)).padStart(4, '0'), DEFAULT_CARD.limitCents, DEFAULT_CARD.closingDay, DEFAULT_CARD.dueDay],
  );
  const { rows } = await db.query<Card>(
    `SELECT ${CARD_COLUMNS} FROM credit_cards WHERE account_id = $1 ${lock ? 'FOR UPDATE' : ''}`,
    [accountId],
  );
  return rows[0];
}

/** Completa o dígito verificador (Luhn) de um número de cartão. */
export function luhnNumber(partial: string): string {
  let sum = 0;
  for (let i = 0; i < partial.length; i += 1) {
    let d = Number(partial[partial.length - 1 - i]);
    if (i % 2 === 0) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return partial + String((10 - (sum % 10)) % 10);
}

async function monthTotals(db: pg.PoolClient | pg.Pool, cardId: string) {
  const { rows } = await db.query<{ invoice_month: string; total: number; paid: number }>(
    `SELECT invoice_month, SUM(total)::bigint AS total, SUM(paid)::bigint AS paid FROM (
       SELECT invoice_month, amount_cents AS total, 0 AS paid FROM card_purchases WHERE card_id = $1
       UNION ALL
       SELECT invoice_month, 0, amount_cents FROM card_payments WHERE card_id = $1
     ) x GROUP BY invoice_month ORDER BY invoice_month DESC`,
    [cardId],
  );
  return rows;
}

export function createCardService(today: () => string = () => todayInSaoPaulo()) {
  async function accountOf(userId: string) {
    const account = await accounts.findByUserId(pool, userId);
    if (!account) throw Errors.notFound('Conta');
    return account;
  }

  function invoiceDto(card: Card, month: string, totalCents: number, paidCents: number) {
    const day = today();
    return {
      month,
      label: monthLabel(month),
      closingDate: closingDate(month, card.closing_day),
      dueDate: dueDate(month, card.due_day),
      totalCents,
      paidCents,
      remainingCents: Math.max(0, totalCents - paidCents),
      status: invoiceStatus({ invoiceMonth: month, closingDay: card.closing_day, dueDay: card.due_day, today: day, totalCents, paidCents }),
    };
  }

  async function summary(userId: string) {
    const account = await accountOf(userId);
    const card = await ensureCard(pool, account.id);
    const rows = await monthTotals(pool, card.id);
    const openMonth = invoiceMonthFor(today(), card.closing_day);
    if (!rows.some((r) => r.invoice_month === openMonth)) rows.unshift({ invoice_month: openMonth, total: 0, paid: 0 });
    const used = rows.reduce((s, r) => s + r.total - r.paid, 0);
    const invoices = rows
      // Ordem do calendário: pagas à esquerda, atual no meio, futura à direita
      .sort((a, b) => a.invoice_month.localeCompare(b.invoice_month))
      .map((r) => invoiceDto(card, r.invoice_month, r.total, r.paid));
    return {
      last4: card.last4,
      blocked: card.blocked,
      virtual: card.virtual_last4 ? { last4: card.virtual_last4, expiry: card.virtual_expiry } : null,
      usedCents: used,
      maxLimitCents: card.max_limit_cents,
      limitCents: card.limit_cents,
      availableCents: Math.max(0, card.limit_cents - used),
      closingDay: card.closing_day,
      dueDay: card.due_day,
      openMonth,
      invoices,
    };
  }

  async function invoice(userId: string, month: string) {
    const account = await accountOf(userId);
    const card = await ensureCard(pool, account.id);
    const totals = (await monthTotals(pool, card.id)).find((r) => r.invoice_month === month) ?? { total: 0, paid: 0 };
    const { rows } = await pool.query<{
      id: string;
      merchant: string;
      category: string;
      amount_cents: number;
      purchased_at: string;
      installment_number: number;
      installments_total: number;
    }>(
      `SELECT id, merchant, category, amount_cents, purchased_at, installment_number, installments_total FROM card_purchases
        WHERE card_id = $1 AND invoice_month = $2 ORDER BY purchased_at DESC, id`,
      [card.id, month],
    );
    return {
      ...invoiceDto(card, month, totals.total, totals.paid),
      purchases: rows.map((p) => ({
        id: p.id,
        merchant: p.merchant,
        category: p.category,
        amountCents: p.amount_cents,
        purchasedAt: p.purchased_at,
        installment: p.installments_total > 1 ? { number: p.installment_number, total: p.installments_total } : null,
      })),
    };
  }

  /** Paga (toda ou parte) de uma fatura com o saldo da conta. */
  async function pay(userId: string, month: string, amountCents: number) {
    const account = await accountOf(userId);
    await withTransaction(async (db) => {
      // Ordem das travas: conta, depois cartão
      const locked = (await accounts.lockAccounts(db, [account.id])).get(account.id)!;
      if (locked.status === 'blocked') throw Errors.accountBlocked();
      const card = await ensureCard(db, account.id, true);
      const totals = (await monthTotals(db, card.id)).find((r) => r.invoice_month === month);
      const remaining = totals ? totals.total - totals.paid : 0;
      if (remaining <= 0) throw CardErrors.invoiceAlreadyPaid();
      if (amountCents > remaining) throw CardErrors.amountAboveInvoice();
      if (locked.balance_cents < amountCents) throw Errors.insufficientFunds();

      await db.query('INSERT INTO card_payments (card_id, invoice_month, amount_cents) VALUES ($1, $2, $3)', [
        card.id,
        month,
        amountCents,
      ]);
      const label = monthLabel(month);
      const { rows: bill } = await db.query<{ id: string }>(
        `INSERT INTO bill_payments (account_id, kind, amount_cents, description) VALUES ($1, 'card_invoice', $2, $3) RETURNING id`,
        [account.id, amountCents, `Fatura do cartão ${label}`],
      );
      await ledger.debitTo(db, account.id, 'card', amountCents, 'card_invoice', bill[0].id, `Fatura do cartão ${label}`);
      await audit({ action: 'card.invoice_paid', actorId: userId, targetType: 'invoice', targetId: month, metadata: { amountCents } }, db);
    });
    return invoice(userId, month);
  }

  /** Bloqueia ou desbloqueia o cartão na hora (perda, suspeita de uso). */
  async function setBlocked(userId: string, blocked: boolean) {
    const account = await accountOf(userId);
    await withTransaction(async (db) => {
      const card = await ensureCard(db, account.id, true);
      await db.query('UPDATE credit_cards SET blocked = $2 WHERE id = $1', [card.id, blocked]);
      await audit({ action: blocked ? 'card.blocked' : 'card.unblocked', actorId: userId, targetType: 'card', targetId: card.id }, db);
      await notify({ userId, kind: 'card', title: blocked ? 'Cartão bloqueado' : 'Cartão desbloqueado', body: blocked ? 'Nenhuma compra nova será aprovada até você desbloquear.' : 'Seu cartão voltou a funcionar.', link: '/cartao' }, db);
    });
    return summary(userId);
  }

  /** Ajusta o limite entre o que já está usado e o máximo aprovado para o cartão. */
  async function setLimit(userId: string, limitCents: number) {
    const account = await accountOf(userId);
    await withTransaction(async (db) => {
      const card = await ensureCard(db, account.id, true);
      const used = (await monthTotals(db, card.id)).reduce((s, r) => s + r.total - r.paid, 0);
      const min = Math.max(10_000, used);
      if (limitCents < min || limitCents > card.max_limit_cents) throw CardErrors.limitOutOfRange(min, card.max_limit_cents);
      await db.query('UPDATE credit_cards SET limit_cents = $2 WHERE id = $1', [card.id, limitCents]);
      await audit({ action: 'card.limit_changed', actorId: userId, targetType: 'card', targetId: card.id, metadata: { from: card.limit_cents, to: limitCents } }, db);
    });
    return summary(userId);
  }

  /**
   * Gera um cartão virtual para compras online. O número completo e o código de segurança
   * aparecem só nesta resposta: o banco guarda apenas o final e a validade.
   */
  async function createVirtual(userId: string) {
    const account = await accountOf(userId);
    return withTransaction(async (db) => {
      const card = await ensureCard(db, account.id, true);
      if (card.blocked) throw CardErrors.cardBlocked();
      const number = luhnNumber('6' + Array.from({ length: 14 }, () => randomInt(0, 10)).join(''));
      const exp = new Date(`${today()}T00:00:00Z`);
      exp.setUTCFullYear(exp.getUTCFullYear() + 5);
      const expiry = `${String(exp.getUTCMonth() + 1).padStart(2, '0')}/${String(exp.getUTCFullYear()).slice(2)}`;
      await db.query('UPDATE credit_cards SET virtual_last4 = $2, virtual_expiry = $3, virtual_created_at = now() WHERE id = $1', [
        card.id,
        number.slice(-4),
        expiry,
      ]);
      await audit({ action: 'card.virtual_created', actorId: userId, targetType: 'card', targetId: card.id, metadata: { last4: number.slice(-4) } }, db);
      return { number, cvv: String(randomInt(0, 1000)).padStart(3, '0'), expiry, last4: number.slice(-4) };
    });
  }

  /** Simula o parcelamento da fatura fechada em 2 a 12 vezes, com juros de 2,99% ao mês. */
  function installmentPlan(remainingCents: number, count: number) {
    const i = INSTALLMENT_MONTHLY_RATE;
    const installment = Math.ceil((remainingCents * i) / (1 - (1 + i) ** -count));
    return { count, installmentCents: installment, totalCents: installment * count, monthlyRate: i };
  }

  async function installmentOptions(userId: string, month: string) {
    const detail = await invoice(userId, month);
    if (detail.status !== 'closed' && detail.status !== 'overdue') throw CardErrors.invoiceNotClosed();
    return [2, 3, 4, 6, 10, 12].map((n) => installmentPlan(detail.remainingCents, n));
  }

  async function payInInstallments(userId: string, month: string, count: number) {
    const account = await accountOf(userId);
    await withTransaction(async (db) => {
      await accounts.lockAccounts(db, [account.id]);
      const card = await ensureCard(db, account.id, true);
      const totals = (await monthTotals(db, card.id)).find((r) => r.invoice_month === month);
      const remaining = totals ? totals.total - totals.paid : 0;
      if (remaining <= 0) throw CardErrors.invoiceAlreadyPaid();
      const status = invoiceStatus({ invoiceMonth: month, closingDay: card.closing_day, dueDay: card.due_day, today: today(), totalCents: totals!.total, paidCents: totals!.paid });
      if (status !== 'closed' && status !== 'overdue') throw CardErrors.invoiceNotClosed();
      const plan = installmentPlan(remaining, count);
      // A fatura atual fica quitada pelo acordo; as parcelas entram nas próximas faturas
      await db.query('INSERT INTO card_payments (card_id, invoice_month, amount_cents) VALUES ($1, $2, $3)', [card.id, month, remaining]);
      await db.query(
        `INSERT INTO card_purchases (card_id, merchant, category, amount_cents, purchased_at, invoice_month, installment_number, installments_total)
         SELECT $1, $2, 'Parcelamento', $3, now(), ($4::date + make_interval(months => n))::date, n, $5
           FROM generate_series(1, $5::int) AS n`,
        [card.id, `Parcelamento da fatura ${monthLabel(month)}`, plan.installmentCents, month, count],
      );
      await audit({ action: 'card.invoice_installments', actorId: userId, targetType: 'invoice', targetId: month, metadata: plan }, db);
    });
    return summary(userId);
  }

  return { summary, invoice, pay, setBlocked, setLimit, createVirtual, installmentOptions, payInInstallments };
}

export type CardService = ReturnType<typeof createCardService>;
