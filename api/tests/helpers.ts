import request from 'supertest';
import { afterAll, beforeAll, beforeEach } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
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
    await pool.query('TRUNCATE transactions, accounts, users RESTART IDENTITY CASCADE');
  });
  afterAll(async () => {
    await pool.end();
  });
}

export function buildApp(risk: RiskClient = fakeRisk(0)) {
  return createApp({ riskClient: risk, riskThreshold: 70 });
}

let counter = 0;
export async function registerCustomer(app: ReturnType<typeof createApp>, name = 'Cliente') {
  counter += 1;
  const email = `cliente${counter}-${Date.now()}@teste.dev`;
  const res = await request(app).post('/auth/register').send({ name, email, password: 'Senha123' }).expect(201);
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
