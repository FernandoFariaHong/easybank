import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { createApp } from '../src/app.js';
import { pool, withTransaction } from '../src/db/pool.js';
import * as ledger from '../src/modules/ledger/ledger.js';
import { migrate } from '../src/db/migrate.js';
import type { RiskClient } from '../src/modules/risk/riskClient.js';

/** Antifraude falso: o teste escolhe o score que quer receber. */
export function fakeRisk(score = 0, reasons: string[] = []): RiskClient & { score: number } {
  const client = {
    score,
    evaluate: async () => ({ score: client.score, reasons: client.score > 0 ? reasons : [] }),
  };
  return client;
}

/** Prepara o banco de teste: aplica migrations uma vez e limpa os dados antes de cada teste. */
export function useTestDatabase() {
  beforeAll(async () => {
    await migrate();
  });
  beforeEach(async () => {
    await pool.query('TRUNCATE transactions, accounts, users, ledger_journals, audit_log, outbox_emails RESTART IDENTITY CASCADE');
  });
  afterAll(async () => {
    await pool.end();
  });
}

/** Relógio fixo às 15h de Brasília: os testes não mudam de resultado no período noturno do Pix. */
export const DAYTIME = () => new Date('2026-12-07T18:00:00Z');
export const TEST_PIN = '2580';

export function buildApp(risk: RiskClient = fakeRisk(0)) {
  return createApp({ riskClient: risk, riskThreshold: 70, now: DAYTIME });
}

/** Cabeçalhos de um cliente logado, já com a senha de transação. */
export const auth = (token: string) => ({ Authorization: `Bearer ${token}`, 'X-Transaction-Pin': TEST_PIN });

/** Ajusta o saldo pelo livro-razão (o banco não deixa mudar o saldo direto). */
export async function setBalance(accountId: string, cents: number) {
  await withTransaction(async (db) => {
    const current = (await db.query<{ balance_cents: number }>('SELECT balance_cents FROM accounts WHERE id = $1', [accountId])).rows[0].balance_cents;
    if (current !== cents) await ledger.creditFrom(db, accountId, 'opening', cents - current, 'opening_balance', accountId, 'Ajuste de teste');
  });
}

let counter = 0;
export async function registerCustomer(app: ReturnType<typeof createApp>, name = 'Cliente') {
  counter += 1;
  const email = `cliente${counter}-${Date.now()}@teste.dev`;
  const res = await request(app).post('/auth/register').send({ name, email, password: 'Senha123', transactionPin: TEST_PIN }).expect(201);
  const me = await request(app).get('/accounts/me').set('Authorization', `Bearer ${res.body.token}`).expect(200);
  return { token: res.body.token as string, email, accountId: me.body.id as string, accountNumber: me.body.number as string };
}

export async function createManager(app: ReturnType<typeof createApp>) {
  const customer = await registerCustomer(app, 'Gerente');
  await pool.query(`UPDATE users SET role = 'manager' WHERE email = $1`, [customer.email]);
  const res = await request(app).post('/auth/login').send({ email: customer.email, password: 'Senha123' }).expect(200);
  return { token: res.body.token as string };
}

export async function balanceOf(accountId: string): Promise<number> {
  const { rows } = await pool.query<{ balance_cents: number }>('SELECT balance_cents FROM accounts WHERE id = $1', [
    accountId,
  ]);
  return rows[0].balance_cents;
}
