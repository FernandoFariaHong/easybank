import type pg from 'pg';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError, Errors } from '../../errors/AppError.js';
import * as accounts from '../accounts/accounts.repository.js';
import * as ledger from '../ledger/ledger.js';
import type { CdiProvider } from './cdi.js';
import { businessDaysBetween, todayInSaoPaulo, yieldCents } from './savings.rules.js';

export interface SavingsBox {
  id: string;
  account_id: string;
  name: string;
  goal_cents: number | null;
  balance_cents: number;
  yield_until: string;
  created_at: string;
}

const BOX_COLUMNS = 'id, account_id, name, goal_cents, balance_cents, yield_until, created_at';
const MAX_BOXES = 10;

export const SavingsErrors = {
  boxNotEmpty: () => new AppError(409, 'BOX_NOT_EMPTY', 'Resgate todo o saldo antes de apagar a caixinha'),
  tooManyBoxes: () => new AppError(422, 'TOO_MANY_BOXES', `Limite de ${MAX_BOXES} caixinhas por conta`),
  insufficientBoxFunds: () => new AppError(422, 'INSUFFICIENT_BOX_FUNDS', 'Saldo da caixinha insuficiente'),
};

export function toBoxDto(box: SavingsBox, totalYieldCents: number) {
  return {
    id: box.id,
    name: box.name,
    goalCents: box.goal_cents,
    balanceCents: box.balance_cents,
    totalYieldCents,
    createdAt: box.created_at,
  };
}

export function createSavingsService(cdi: CdiProvider, today: () => string = () => todayInSaoPaulo()) {
  /**
   * Credita o rendimento pendente de uma caixinha já travada (FOR UPDATE).
   * Em leituras, só avança a data se rendeu ao menos 1 centavo (saldo pequeno não perde rendimento).
   * Em depósito/resgate avança sempre, porque o saldo vai mudar a partir de hoje.
   */
  async function accrue(db: pg.PoolClient, box: SavingsBox, annualRate: number, advanceAlways: boolean) {
    const day = today();
    const days = businessDaysBetween(box.yield_until, day);
    const gain = yieldCents(box.balance_cents, annualRate, days);
    if (gain > 0) {
      await db.query(`INSERT INTO savings_movements (box_id, kind, amount_cents) VALUES ($1, 'yield', $2)`, [box.id, gain]);
      box.balance_cents += gain;
    }
    if (gain > 0 || advanceAlways || box.balance_cents === 0) {
      await db.query('UPDATE savings_boxes SET balance_cents = $2, yield_until = $3 WHERE id = $1', [
        box.id,
        box.balance_cents,
        day,
      ]);
      box.yield_until = day;
    }
  }

  async function accountOf(userId: string) {
    const account = await accounts.findByUserId(pool, userId);
    if (!account) throw Errors.notFound('Conta');
    return account;
  }

  async function lockBox(db: pg.PoolClient, accountId: string, boxId: string): Promise<SavingsBox> {
    const { rows } = await db.query<SavingsBox>(
      `SELECT ${BOX_COLUMNS} FROM savings_boxes WHERE id = $1 AND account_id = $2 FOR UPDATE`,
      [boxId, accountId],
    );
    if (!rows[0]) throw Errors.notFound('Caixinha');
    return rows[0];
  }

  async function totalYield(db: pg.PoolClient | pg.Pool, boxIds: string[]): Promise<Map<string, number>> {
    const { rows } = await db.query<{ box_id: string; total: number }>(
      `SELECT box_id, COALESCE(SUM(amount_cents), 0)::bigint AS total FROM savings_movements
        WHERE kind = 'yield' AND box_id = ANY($1::uuid[]) GROUP BY box_id`,
      [boxIds],
    );
    return new Map(rows.map((r) => [r.box_id, r.total]));
  }

  async function list(userId: string) {
    const account = await accountOf(userId);
    const { annualRate } = await cdi.current();
    const boxes = await withTransaction(async (db) => {
      const { rows } = await db.query<SavingsBox>(
        `SELECT ${BOX_COLUMNS} FROM savings_boxes WHERE account_id = $1 ORDER BY created_at, id FOR UPDATE`,
        [account.id],
      );
      for (const box of rows) await accrue(db, box, annualRate, false);
      return rows;
    });
    const yields = await totalYield(pool, boxes.map((b) => b.id));
    return boxes.map((b) => toBoxDto(b, yields.get(b.id) ?? 0));
  }

  async function create(userId: string, input: { name: string; goalCents?: number }) {
    const account = await accountOf(userId);
    return withTransaction(async (db) => {
      // Trava a conta para a contagem de caixinhas não furar com requisições simultâneas
      await accounts.lockAccounts(db, [account.id]);
      const { rows: count } = await db.query<{ n: number }>(
        'SELECT COUNT(*)::int AS n FROM savings_boxes WHERE account_id = $1',
        [account.id],
      );
      if (count[0].n >= MAX_BOXES) throw SavingsErrors.tooManyBoxes();
      const { rows } = await db.query<SavingsBox>(
        `INSERT INTO savings_boxes (account_id, name, goal_cents, yield_until) VALUES ($1, $2, $3, $4)
         RETURNING ${BOX_COLUMNS}`,
        [account.id, input.name, input.goalCents ?? null, today()],
      );
      return toBoxDto(rows[0], 0);
    });
  }

  /** Guardar (conta → caixinha) ou resgatar (caixinha → conta), tudo numa transação só. */
  async function move(userId: string, boxId: string, kind: 'deposit' | 'withdraw', amountCents: number) {
    const account = await accountOf(userId);
    const { annualRate } = await cdi.current();
    return withTransaction(async (db) => {
      // Mesma ordem de travas em todas as operações: conta, depois caixinha
      const locked = (await accounts.lockAccounts(db, [account.id])).get(account.id)!;
      if (locked.status === 'blocked') throw Errors.accountBlocked();
      const box = await lockBox(db, account.id, boxId);
      await accrue(db, box, annualRate, true);

      if (kind === 'deposit') {
        if (locked.balance_cents < amountCents) throw Errors.insufficientFunds();
        await ledger.debitTo(db, account.id, 'savings', amountCents, 'savings_deposit', box.id, `Guardado em ${box.name}`);
        box.balance_cents += amountCents;
      } else {
        if (box.balance_cents < amountCents) throw SavingsErrors.insufficientBoxFunds();
        await ledger.creditFrom(db, account.id, 'savings', amountCents, 'savings_withdraw', box.id, `Resgate de ${box.name}`);
        box.balance_cents -= amountCents;
      }
      await db.query('UPDATE savings_boxes SET balance_cents = $2 WHERE id = $1', [box.id, box.balance_cents]);
      await db.query('INSERT INTO savings_movements (box_id, kind, amount_cents) VALUES ($1, $2, $3)', [
        box.id,
        kind,
        amountCents,
      ]);
      const yields = await totalYield(db, [box.id]);
      return toBoxDto(box, yields.get(box.id) ?? 0);
    });
  }

  async function remove(userId: string, boxId: string) {
    const account = await accountOf(userId);
    const { annualRate } = await cdi.current();
    await withTransaction(async (db) => {
      const box = await lockBox(db, account.id, boxId);
      await accrue(db, box, annualRate, false);
      if (box.balance_cents > 0) throw SavingsErrors.boxNotEmpty();
      await db.query('DELETE FROM savings_boxes WHERE id = $1', [box.id]);
    });
  }

  async function movements(userId: string, boxId: string) {
    const account = await accountOf(userId);
    const { rows } = await pool.query<{ id: string; kind: string; amount_cents: number; created_at: string }>(
      `SELECT m.id, m.kind, m.amount_cents, m.created_at FROM savings_movements m
         JOIN savings_boxes b ON b.id = m.box_id
        WHERE b.id = $1 AND b.account_id = $2
        ORDER BY m.created_at DESC, m.id LIMIT 50`,
      [boxId, account.id],
    );
    return rows.map((m) => ({ id: m.id, kind: m.kind, amountCents: m.amount_cents, createdAt: m.created_at }));
  }

  return { list, create, move, remove, movements, cdi };
}

export type SavingsService = ReturnType<typeof createSavingsService>;
