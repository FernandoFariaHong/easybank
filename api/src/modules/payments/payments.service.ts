import { randomInt } from 'node:crypto';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError, Errors } from '../../errors/AppError.js';
import * as accounts from '../accounts/accounts.repository.js';
import { audit } from '../audit/audit.js';
import * as ledger from '../ledger/ledger.js';
import { todayInSaoPaulo } from '../savings/savings.rules.js';
import { buildBoleto, parseBoleto } from './boleto.rules.js';

export const OPERATORS = ['Vivo', 'Claro', 'TIM', 'Oi'] as const;
export const RECHARGE_AMOUNTS = [1_500, 2_000, 3_000, 5_000, 10_000];

export const PaymentErrors = {
  invalidBoleto: () => new AppError(422, 'INVALID_BOLETO', 'Código do boleto inválido. Confira os 47 números.'),
  boletoWithoutAmount: () => new AppError(422, 'BOLETO_WITHOUT_AMOUNT', 'Boleto sem valor definido'),
  boletoOverdue: () => new AppError(422, 'BOLETO_OVERDUE', 'Boleto vencido. Peça um novo ao emissor.'),
  boletoAlreadyPaid: () => new AppError(409, 'BOLETO_ALREADY_PAID', 'Este boleto já foi pago'),
};

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function createPaymentsService(today: () => string = () => todayInSaoPaulo()) {
  async function accountOf(userId: string) {
    const account = await accounts.findByUserId(pool, userId);
    if (!account) throw Errors.notFound('Conta');
    return account;
  }

  function readBoleto(code: string) {
    const parsed = parseBoleto(code);
    if (!parsed) throw PaymentErrors.invalidBoleto();
    if (parsed.amountCents === 0) throw PaymentErrors.boletoWithoutAmount();
    return { ...parsed, overdue: parsed.dueDate !== null && parsed.dueDate < today() };
  }

  /** Mostra o que o boleto cobra antes de pagar. */
  function previewBoleto(code: string) {
    const b = readBoleto(code);
    return { bankCode: b.bankCode, amountCents: b.amountCents, dueDate: b.dueDate, overdue: b.overdue };
  }

  /** Boleto de demonstração válido, vencendo em 5 dias. */
  function exampleBoleto() {
    const due = new Date(`${today()}T00:00:00Z`);
    due.setUTCDate(due.getUTCDate() + 5);
    return {
      code: buildBoleto({
        bankCode: '001',
        amountCents: randomInt(5_000, 40_000),
        dueDate: due.toISOString().slice(0, 10),
        freeField: String(randomInt(1e9, 1e10)) + String(randomInt(1e9, 1e10)),
      }),
    };
  }

  async function payBoleto(userId: string, code: string, description?: string) {
    const account = await accountOf(userId);
    const b = readBoleto(code);
    if (b.overdue) throw PaymentErrors.boletoOverdue();
    return withTransaction(async (db) => {
      const locked = (await accounts.lockAccounts(db, [account.id])).get(account.id)!;
      if (locked.status === 'blocked') throw Errors.accountBlocked();
      if (locked.balance_cents < b.amountCents) throw Errors.insufficientFunds();
      const { rows } = await db
        .query<{ id: string; created_at: string }>(
          `INSERT INTO bill_payments (account_id, kind, amount_cents, description, reference)
           VALUES ($1, 'boleto', $2, $3, $4) RETURNING id, created_at`,
          [account.id, b.amountCents, description?.trim() || `Boleto banco ${b.bankCode}`, b.barcode],
        )
        .catch((error: { code?: string }) => {
          if (error.code === '23505') throw PaymentErrors.boletoAlreadyPaid();
          throw error;
        });
      await ledger.debitTo(db, account.id, 'boleto', b.amountCents, 'boleto', rows[0].id, `Boleto banco ${b.bankCode}`);
      await audit({ action: 'boleto.paid', actorId: userId, targetType: 'bill_payment', targetId: rows[0].id, metadata: { amountCents: b.amountCents, bankCode: b.bankCode } }, db);
      return { id: rows[0].id, amountCents: b.amountCents, paidAt: rows[0].created_at };
    });
  }

  async function recharge(userId: string, input: { operator: (typeof OPERATORS)[number]; phone: string; amountCents: number }) {
    const account = await accountOf(userId);
    return withTransaction(async (db) => {
      const locked = (await accounts.lockAccounts(db, [account.id])).get(account.id)!;
      if (locked.status === 'blocked') throw Errors.accountBlocked();
      if (locked.balance_cents < input.amountCents) throw Errors.insufficientFunds();
      const phone = `(${input.phone.slice(0, 2)}) ${input.phone.slice(2, 7)}-${input.phone.slice(7)}`;
      const { rows } = await db.query<{ id: string; created_at: string }>(
        `INSERT INTO bill_payments (account_id, kind, amount_cents, description)
         VALUES ($1, 'recharge', $2, $3) RETURNING id, created_at`,
        [account.id, input.amountCents, `Recarga ${input.operator} ${phone} (${brl.format(input.amountCents / 100)})`],
      );
      await ledger.debitTo(db, account.id, 'recharge', input.amountCents, 'recharge', rows[0].id, `Recarga ${input.operator}`);
      await audit({ action: 'recharge.paid', actorId: userId, targetType: 'bill_payment', targetId: rows[0].id, metadata: { amountCents: input.amountCents, operator: input.operator } }, db);
      return { id: rows[0].id, amountCents: input.amountCents, paidAt: rows[0].created_at };
    });
  }

  return { previewBoleto, exampleBoleto, payBoleto, recharge };
}

export type PaymentsService = ReturnType<typeof createPaymentsService>;
