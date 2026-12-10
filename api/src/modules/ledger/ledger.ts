import type pg from 'pg';
import type { DbClient } from '../../db/pool.js';

/**
 * Contas contábeis do "outro lado" quando o dinheiro sai ou entra do banco:
 * - welcome_bonus: crédito de boas-vindas
 * - opening: saldo de abertura (dados que já existiam)
 * - pix_review: dinheiro retido enquanto o Pix está em análise
 * - boleto, recharge, card: liquidação com o banco do boleto, a operadora e o cartão
 * - savings: dinheiro guardado nas caixinhas
 */
export type Book = 'welcome_bonus' | 'opening' | 'pix_review' | 'boleto' | 'recharge' | 'card' | 'savings';

export type Leg = { accountId: string; amountCents: number } | { book: Book; amountCents: number };

export interface JournalEntry {
  kind: string;
  referenceId?: string | null;
  description?: string;
  legs: Leg[];
}

/**
 * Registra um lançamento de partidas dobradas. As linhas precisam somar zero.
 * O banco aplica a linha no saldo da conta (trigger) e confere a soma no COMMIT,
 * então o saldo nunca muda por fora do livro-razão.
 */
export async function post(db: pg.PoolClient, entry: JournalEntry): Promise<string> {
  const legs = entry.legs.filter((l) => l.amountCents !== 0);
  const sum = legs.reduce((s, l) => s + l.amountCents, 0);
  if (legs.length < 2 || sum !== 0) throw new Error(`Lançamento ${entry.kind} não fecha em zero`);

  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO ledger_journals (kind, reference_id, description) VALUES ($1, $2, $3) RETURNING id',
    [entry.kind, entry.referenceId ?? null, entry.description ?? null],
  );
  const journalId = rows[0].id;
  await db.query(
    `INSERT INTO ledger_lines (journal_id, account_id, book, amount_cents)
     SELECT $1, a, b, v FROM unnest($2::uuid[], $3::text[], $4::bigint[]) AS t(a, b, v)`,
    [
      journalId,
      legs.map((l) => ('accountId' in l ? l.accountId : null)),
      legs.map((l) => ('book' in l ? l.book : null)),
      legs.map((l) => l.amountCents),
    ],
  );
  return journalId;
}

/** Saída da conta para uma conta contábil (boleto, recarga, cartão, caixinha). */
export function debitTo(db: pg.PoolClient, accountId: string, book: Book, amountCents: number, kind: string, referenceId?: string, description?: string) {
  return post(db, { kind, referenceId, description, legs: [{ accountId, amountCents: -amountCents }, { book, amountCents }] });
}

/** Entrada na conta vinda de uma conta contábil. */
export function creditFrom(db: pg.PoolClient, accountId: string, book: Book, amountCents: number, kind: string, referenceId?: string, description?: string) {
  return post(db, { kind, referenceId, description, legs: [{ book, amountCents: -amountCents }, { accountId, amountCents }] });
}

export interface ReconciliationRow {
  accountId: string;
  number: string;
  balanceCents: number;
  ledgerCents: number;
}

/** Confere se o saldo de cada conta bate com a soma das linhas do livro-razão. */
export async function reconcile(db: DbClient) {
  const { rows } = await db.query<{ id: string; number: string; balance_cents: number; ledger: number }>(
    `SELECT a.id, a.number, a.balance_cents, COALESCE(SUM(l.amount_cents), 0)::bigint AS ledger
       FROM accounts a LEFT JOIN ledger_lines l ON l.account_id = a.id
      GROUP BY a.id ORDER BY a.number`,
  );
  const { rows: totals } = await db.query<{ total: number; journals: number; lines: number }>(
    `SELECT COALESCE(SUM(amount_cents), 0)::bigint AS total, COUNT(DISTINCT journal_id)::int AS journals, COUNT(*)::int AS lines
       FROM ledger_lines`,
  );
  const mismatches: ReconciliationRow[] = rows
    .filter((r) => r.balance_cents !== r.ledger)
    .map((r) => ({ accountId: r.id, number: r.number, balanceCents: r.balance_cents, ledgerCents: r.ledger }));
  return {
    ok: mismatches.length === 0 && totals[0].total === 0,
    accounts: rows.length,
    journals: totals[0].journals,
    lines: totals[0].lines,
    sumOfAllLinesCents: totals[0].total,
    mismatches,
  };
}
