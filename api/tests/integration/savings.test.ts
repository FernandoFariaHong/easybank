import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { fixedCdi } from '../../src/modules/savings/cdi.js';
import { balanceOf, fakeRisk, registerCustomer, useTestDatabase } from '../helpers.js';

useTestDatabase();

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

/** App com CDI fixo e um "hoje" que o teste controla. */
function buildSavingsApp(start = '2026-12-07') {
  const clock = { today: start };
  const app = createApp({ riskClient: fakeRisk(0), cdi: fixedCdi(13.65), today: () => clock.today });
  return { app, clock };
}

async function createBox(app: ReturnType<typeof createApp>, token: string, body: object = { name: 'Viagem' }) {
  const res = await request(app).post('/savings').set(auth(token)).send(body).expect(201);
  return res.body.id as string;
}

describe('caixinhas', () => {
  it('cria, guarda e resgata movendo dinheiro entre conta e caixinha', async () => {
    const { app } = buildSavingsApp();
    const ana = await registerCustomer(app);
    const id = await createBox(app, ana.token, { name: 'Viagem', goalCents: 500_000 });

    const dep = await request(app).post(`/savings/${id}/deposit`).set(auth(ana.token)).send({ amountCents: 30_000 }).expect(200);
    expect(dep.body).toMatchObject({ name: 'Viagem', goalCents: 500_000, balanceCents: 30_000 });
    expect(await balanceOf(ana.accountId)).toBe(70_000);

    await request(app).post(`/savings/${id}/withdraw`).set(auth(ana.token)).send({ amountCents: 10_000 }).expect(200);
    expect(await balanceOf(ana.accountId)).toBe(80_000);

    const list = await request(app).get('/savings').set(auth(ana.token)).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].balanceCents).toBe(20_000);

    const moves = await request(app).get(`/savings/${id}/movements`).set(auth(ana.token)).expect(200);
    expect(moves.body.items.map((m: { kind: string }) => m.kind).sort()).toEqual(['deposit', 'withdraw']);
  });

  it('rende pelo CDI conforme passam os dias úteis', async () => {
    const { app, clock } = buildSavingsApp('2026-12-07');
    const ana = await registerCustomer(app);
    const id = await createBox(app, ana.token);
    await request(app).post(`/savings/${id}/deposit`).set(auth(ana.token)).send({ amountCents: 100_000 }).expect(200);

    clock.today = '2026-12-14'; // 5 dias úteis depois
    const list = await request(app).get('/savings').set(auth(ana.token)).expect(200);
    // 100_000 * (1,1365^(5/252) - 1) = 254,3... centavos
    expect(list.body.items[0]).toMatchObject({ balanceCents: 100_254, totalYieldCents: 254 });

    // Ler de novo no mesmo dia não rende duas vezes
    const again = await request(app).get('/savings').set(auth(ana.token)).expect(200);
    expect(again.body.items[0].balanceCents).toBe(100_254);
  });

  it('recusa guardar mais do que o saldo e resgatar mais do que tem na caixinha', async () => {
    const { app } = buildSavingsApp();
    const ana = await registerCustomer(app);
    const id = await createBox(app, ana.token);

    const dep = await request(app).post(`/savings/${id}/deposit`).set(auth(ana.token)).send({ amountCents: 100_001 }).expect(422);
    expect(dep.body.error.code).toBe('INSUFFICIENT_FUNDS');
    const wd = await request(app).post(`/savings/${id}/withdraw`).set(auth(ana.token)).send({ amountCents: 1 }).expect(422);
    expect(wd.body.error.code).toBe('INSUFFICIENT_BOX_FUNDS');
    expect(await balanceOf(ana.accountId)).toBe(100_000);
  });

  it('não deixa mexer na caixinha de outro cliente', async () => {
    const { app } = buildSavingsApp();
    const ana = await registerCustomer(app);
    const bia = await registerCustomer(app);
    const id = await createBox(app, ana.token);

    await request(app).post(`/savings/${id}/deposit`).set(auth(bia.token)).send({ amountCents: 1_000 }).expect(404);
    await request(app).get(`/savings/${id}/movements`).set(auth(bia.token)).expect(200).expect((r) => {
      expect(r.body.items).toEqual([]);
    });
    await request(app).delete(`/savings/${id}`).set(auth(bia.token)).expect(404);
  });

  it('só apaga caixinha vazia', async () => {
    const { app } = buildSavingsApp();
    const ana = await registerCustomer(app);
    const id = await createBox(app, ana.token);
    await request(app).post(`/savings/${id}/deposit`).set(auth(ana.token)).send({ amountCents: 5_000 }).expect(200);

    const res = await request(app).delete(`/savings/${id}`).set(auth(ana.token)).expect(409);
    expect(res.body.error.code).toBe('BOX_NOT_EMPTY');

    await request(app).post(`/savings/${id}/withdraw`).set(auth(ana.token)).send({ amountCents: 5_000 }).expect(200);
    await request(app).delete(`/savings/${id}`).set(auth(ana.token)).expect(204);
  });

  it('guardar em paralelo nunca deixa o saldo negativo', async () => {
    const { app } = buildSavingsApp();
    const ana = await registerCustomer(app);
    const id = await createBox(app, ana.token);

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app).post(`/savings/${id}/deposit`).set(auth(ana.token)).send({ amountCents: 30_000 }),
      ),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect(await balanceOf(ana.accountId)).toBe(10_000);
    const { rows } = await pool.query('SELECT balance_cents FROM savings_boxes WHERE id = $1', [id]);
    expect(rows[0].balance_cents).toBe(90_000);
  });

  it('valida os dados e mostra a taxa do CDI', async () => {
    const { app } = buildSavingsApp();
    const ana = await registerCustomer(app);
    await request(app).post('/savings').set(auth(ana.token)).send({ name: '' }).expect(400);
    await request(app).post('/savings/nao-e-uuid/deposit').set(auth(ana.token)).send({ amountCents: 1 }).expect(400);
    const rate = await request(app).get('/savings/rate').set(auth(ana.token)).expect(200);
    expect(rate.body).toMatchObject({ cdiAnnualRate: 13.65, percentOfCdi: 100 });
    await request(app).get('/savings').expect(401);
  });
});
