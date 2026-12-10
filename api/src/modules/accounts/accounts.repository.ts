import type { DbClient } from '../../db/pool.js';

export interface Account {
  id: string;
  user_id: string;
  number: string;
  balance_cents: number;
  status: 'active' | 'blocked';
  pix_day_limit_cents: number;
  pix_night_limit_cents: number;
}

const ACCOUNT_COLUMNS = 'a.id, a.user_id, a.number, a.balance_cents, a.status, a.pix_day_limit_cents, a.pix_night_limit_cents';

export async function findByUserId(db: DbClient, userId: string): Promise<Account | undefined> {
  const { rows } = await db.query<Account>(`SELECT ${ACCOUNT_COLUMNS} FROM accounts a WHERE a.user_id = $1`, [userId]);
  return rows[0];
}

export async function findByNumber(db: DbClient, number: string): Promise<Account | undefined> {
  const { rows } = await db.query<Account>(`SELECT ${ACCOUNT_COLUMNS} FROM accounts a WHERE a.number = $1`, [number]);
  return rows[0];
}

/** Chave Pix: o e-mail do titular ou uma das chaves aleatórias cadastradas. */
export async function findByPixKey(db: DbClient, key: string): Promise<Account | undefined> {
  const { rows } = await db.query<Account>(
    `SELECT ${ACCOUNT_COLUMNS} FROM accounts a JOIN users u ON u.id = a.user_id WHERE u.email = $1
     UNION ALL
     SELECT ${ACCOUNT_COLUMNS} FROM accounts a JOIN pix_keys k ON k.account_id = a.id WHERE k.key = $1
     LIMIT 1`,
    [key.toLowerCase()],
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

export async function setStatus(db: DbClient, accountId: string, status: Account['status']): Promise<Account | undefined> {
  const { rows } = await db.query<Account>(
    `UPDATE accounts a SET status = $2 WHERE a.id = $1 RETURNING ${ACCOUNT_COLUMNS}`,
    [accountId, status],
  );
  return rows[0];
}
