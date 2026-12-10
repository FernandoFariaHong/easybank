import type { DbClient } from '../../db/pool.js';

export interface Account {
  id: string;
  user_id: string;
  number: string;
  balance_cents: number;
  status: 'active' | 'blocked';
}

export interface StatementEntry {
  id: string;
  direction: 'in' | 'out';
  amount_cents: number;
  type: 'transfer' | 'pix';
  status: 'completed' | 'pending_review' | 'rejected';
  description: string | null;
  counterpart_name: string;
  counterpart_account: string;
  created_at: string;
}

const ACCOUNT_COLUMNS = 'a.id, a.user_id, a.number, a.balance_cents, a.status';

export async function findByUserId(db: DbClient, userId: string): Promise<Account | undefined> {
  const { rows } = await db.query<Account>(`SELECT ${ACCOUNT_COLUMNS} FROM accounts a WHERE a.user_id = $1`, [userId]);
  return rows[0];
}

export async function findByNumber(db: DbClient, number: string): Promise<Account | undefined> {
  const { rows } = await db.query<Account>(`SELECT ${ACCOUNT_COLUMNS} FROM accounts a WHERE a.number = $1`, [number]);
  return rows[0];
}

/** Chave Pix simulada: o e-mail do titular. */
export async function findByPixKey(db: DbClient, email: string): Promise<Account | undefined> {
  const { rows } = await db.query<Account>(
    `SELECT ${ACCOUNT_COLUMNS} FROM accounts a JOIN users u ON u.id = a.user_id WHERE u.email = $1`,
    [email.toLowerCase()],
  );
  return rows[0];
}

/**
 * Trava as contas (SELECT ... FOR UPDATE) sempre na mesma ordem de id,
 * para duas transferências cruzadas (A→B e B→A) não causarem deadlock.
 */
export async function lockAccounts(db: DbClient, ids: string[]): Promise<Map<string, Account>> {
  const { rows } = await db.query<Account>(
    `SELECT ${ACCOUNT_COLUMNS} FROM accounts a WHERE a.id = ANY($1::uuid[]) ORDER BY a.id FOR UPDATE`,
    [ids],
  );
  return new Map(rows.map((row) => [row.id, row]));
}

export async function addToBalance(db: DbClient, accountId: string, deltaCents: number): Promise<void> {
  await db.query('UPDATE accounts SET balance_cents = balance_cents + $2 WHERE id = $1', [accountId, deltaCents]);
}

export async function setStatus(db: DbClient, accountId: string, status: Account['status']): Promise<Account | undefined> {
  const { rows } = await db.query<Account>(
    `UPDATE accounts a SET status = $2 WHERE a.id = $1 RETURNING ${ACCOUNT_COLUMNS}`,
    [accountId, status],
  );
  return rows[0];
}

export async function getStatement(
  db: DbClient,
  accountId: string,
  limit: number,
  offset: number,
): Promise<StatementEntry[]> {
  const { rows } = await db.query<StatementEntry>(
    `SELECT t.id,
            CASE WHEN t.from_account_id = $1 THEN 'out' ELSE 'in' END AS direction,
            t.amount_cents, t.type, t.status, t.description,
            cu.name AS counterpart_name, ca.number AS counterpart_account, t.created_at
       FROM transactions t
       JOIN accounts ca ON ca.id = CASE WHEN t.from_account_id = $1 THEN t.to_account_id ELSE t.from_account_id END
       JOIN users cu ON cu.id = ca.user_id
      WHERE t.from_account_id = $1
         -- quem recebe só vê o crédito depois de concluído
         OR (t.to_account_id = $1 AND t.status = 'completed')
      ORDER BY t.created_at DESC, t.id
      LIMIT $2 OFFSET $3`,
    [accountId, limit, offset],
  );
  return rows;
}
