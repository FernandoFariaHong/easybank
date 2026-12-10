import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { httpRiskClient } from '../../src/modules/risk/riskClient.js';
import { auth, balanceOf, DAYTIME, registerCustomer, setBalance, useTestDatabase } from '../helpers.js';

/**
 * Teste ponta a ponta com o serviço antifraude Python de verdade.
 * Só roda quando ANTIFRAUD_TEST_URL está definida (ex.: http://localhost:8000)
 * e o serviço está lendo o banco de teste (DATABASE_URL=.../easybank_test).
 */
const url = process.env.ANTIFRAUD_TEST_URL;

describe.skipIf(!url)('API Node + antifraude Python', () => {
  useTestDatabase();

  it('transferência comum é concluída; valor fora do padrão para destinatário novo vai para análise', async () => {
    const app = createApp({ riskClient: httpRiskClient(url!), riskThreshold: 70, now: DAYTIME });
    const ana = await registerCustomer(app);
    const bia = await registerCustomer(app);
    const carla = await registerCustomer(app);
    await setBalance(ana.accountId, 5_000_000); // R$ 50.000
    await pool.query('UPDATE accounts SET pix_day_limit_cents = 5000000 WHERE id = $1', [ana.accountId]);
    const headers = auth(ana.token);

    // 1) R$ 10 para a Bia: sem histórico e valor baixo → concluída
    const normal = await request(app).post('/transfers').set(headers).send({ toAccountNumber: bia.accountNumber, amountCents: 1_000 });
    expect(normal.body.status).toBe('completed');

    // 2) R$ 15.000 para a Carla: fora do padrão (40) + valor alto (25) + destinatário novo (10) = 75 → análise
    const risky = await request(app).post('/transfers').set(headers).send({ toAccountNumber: carla.accountNumber, amountCents: 1_500_000 });
    expect(risky.status).toBe(201);
    expect(risky.body.status).toBe('pending_review');
    expect(risky.body.riskScore).toBeGreaterThanOrEqual(75);
    expect(risky.body.riskReasons).toEqual(expect.arrayContaining(['OUT_OF_PATTERN_AMOUNT', 'LARGE_AMOUNT', 'NEW_RECIPIENT']));

    // o valor saiu da Ana, mas ainda não chegou à Carla
    expect(await balanceOf(ana.accountId)).toBe(5_000_000 - 1_000 - 1_500_000);
    expect(await balanceOf(carla.accountId)).toBe(100_000);
  });
});
