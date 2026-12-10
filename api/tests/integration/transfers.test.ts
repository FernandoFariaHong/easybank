import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { balanceOf, buildApp, createManager, fakeRisk, registerCustomer, useTestDatabase, auth } from '../helpers.js';

useTestDatabase();


describe('POST /transfers', () => {
  it('transfere por número da conta e atualiza os dois saldos', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app, 'Ana');
    const bia = await registerCustomer(app, 'Bia');

    const res = await request(app)
      .post('/transfers')
      .set(auth(ana.token))
      .send({ toAccountNumber: bia.accountNumber, amountCents: 25_050, description: 'Almoço' })
      .expect(201);

    expect(res.body).toMatchObject({ status: 'completed', amountCents: 25_050, type: 'transfer' });
    expect(await balanceOf(ana.accountId)).toBe(74_950);
    expect(await balanceOf(bia.accountId)).toBe(125_050);
  });

  it('faz Pix usando o e-mail como chave', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app);
    const bia = await registerCustomer(app);
    const res = await request(app).post('/transfers').set(auth(ana.token)).send({ pixKey: bia.email, amountCents: 1_000 }).expect(201);
    expect(res.body.type).toBe('pix');
    expect(await balanceOf(bia.accountId)).toBe(101_000);
  });

  it('recusa saldo insuficiente sem alterar nenhum saldo', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app);
    const bia = await registerCustomer(app);
    const res = await request(app)
      .post('/transfers')
      .set(auth(ana.token))
      .send({ toAccountNumber: bia.accountNumber, amountCents: 100_001 })
      .expect(422);
    expect(res.body.error.code).toBe('INSUFFICIENT_FUNDS');
    expect(await balanceOf(ana.accountId)).toBe(100_000);
    expect(await balanceOf(bia.accountId)).toBe(100_000);
  });

  it('recusa transferência para a própria conta e destino inexistente', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app);
    const self = await request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: ana.accountNumber, amountCents: 100 });
    expect(self.body.error.code).toBe('SAME_ACCOUNT');
    await request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: '999999', amountCents: 100 }).expect(404);
  });

  it('valida o corpo (valor em centavos inteiros e um único destino)', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app);
    await request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: '100002', amountCents: 10.5 }).expect(400);
    await request(app).post('/transfers').set(auth(ana.token)).send({ amountCents: 100 }).expect(400);
    await request(app)
      .post('/transfers')
      .set(auth(ana.token))
      .send({ toAccountNumber: '100002', pixKey: 'a@b.dev', amountCents: 100 })
      .expect(400);
  });

  it('nunca deixa saldo negativo com várias transferências simultâneas', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app);
    const bia = await registerCustomer(app);

    // 10 transferências de R$ 300 ao mesmo tempo, com saldo de R$ 1.000: só 3 podem passar
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: bia.accountNumber, amountCents: 30_000 }),
      ),
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 422)).toHaveLength(7);
    expect(await balanceOf(ana.accountId)).toBe(10_000);
    expect(await balanceOf(bia.accountId)).toBe(190_000);
  });

  it('não duplica a transferência quando a mesma Idempotency-Key é reenviada', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app);
    const bia = await registerCustomer(app);
    const send = () =>
      request(app)
        .post('/transfers')
        .set(auth(ana.token))
        .set('Idempotency-Key', 'pedido-123456')
        .send({ toAccountNumber: bia.accountNumber, amountCents: 5_000 });

    const first = await send().expect(201);
    const second = await send().expect(200);
    expect(second.body.id).toBe(first.body.id);
    expect(await balanceOf(ana.accountId)).toBe(95_000);
  });
});

describe('antifraude e revisão do gerente', () => {
  it('score alto deixa a transferência em análise: debita a origem, mas não credita o destino', async () => {
    const app = buildApp(fakeRisk(85, ['HIGH_AMOUNT']));
    const ana = await registerCustomer(app);
    const bia = await registerCustomer(app);

    const res = await request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: bia.accountNumber, amountCents: 50_000 }).expect(201);
    expect(res.body).toMatchObject({ status: 'pending_review', riskScore: 85, riskReasons: ['HIGH_AMOUNT'] });
    expect(await balanceOf(ana.accountId)).toBe(50_000);
    expect(await balanceOf(bia.accountId)).toBe(100_000);

    // quem recebe ainda não vê a transação no extrato
    const statement = await request(app).get('/accounts/me/statement').set(auth(bia.token)).expect(200);
    expect(statement.body.items.map((i: { type: string }) => i.type)).toEqual(['bonus']);
  });

  it('gerente aprova: o valor chega ao destino', async () => {
    const app = buildApp(fakeRisk(90));
    const ana = await registerCustomer(app);
    const bia = await registerCustomer(app);
    const manager = await createManager(app);
    const tx = await request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: bia.accountNumber, amountCents: 40_000 });

    const pending = await request(app).get('/manager/transactions?status=pending_review').set(auth(manager.token)).expect(200);
    expect(pending.body.map((t: { id: string }) => t.id)).toContain(tx.body.id);
    expect(pending.body[0]).toMatchObject({
      from: { accountNumber: ana.accountNumber },
      to: { accountNumber: bia.accountNumber },
    });

    const approved = await request(app).post(`/manager/transactions/${tx.body.id}/approve`).set(auth(manager.token)).expect(200);
    expect(approved.body.status).toBe('completed');
    expect(await balanceOf(bia.accountId)).toBe(140_000);

    // não dá para revisar duas vezes
    await request(app).post(`/manager/transactions/${tx.body.id}/reject`).set(auth(manager.token)).expect(409);
  });

  it('gerente rejeita: o valor volta para a origem', async () => {
    const app = buildApp(fakeRisk(90));
    const ana = await registerCustomer(app);
    const bia = await registerCustomer(app);
    const manager = await createManager(app);
    const tx = await request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: bia.accountNumber, amountCents: 40_000 });

    const rejected = await request(app).post(`/manager/transactions/${tx.body.id}/reject`).set(auth(manager.token)).expect(200);
    expect(rejected.body.status).toBe('rejected');
    expect(await balanceOf(ana.accountId)).toBe(100_000);
    expect(await balanceOf(bia.accountId)).toBe(100_000);
  });

  it('gerente bloqueia uma conta e ela não consegue mais transferir', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app);
    const bia = await registerCustomer(app);
    const manager = await createManager(app);

    await request(app).patch(`/manager/accounts/${ana.accountId}/status`).set(auth(manager.token)).send({ status: 'blocked' }).expect(200);
    const res = await request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: bia.accountNumber, amountCents: 100 }).expect(422);
    expect(res.body.error.code).toBe('ACCOUNT_BLOCKED');
  });

  it('cliente comum não acessa rotas do gerente', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app);
    await request(app).get('/manager/customers').set(auth(ana.token)).expect(403);
  });
});

describe('GET /accounts/me/statement', () => {
  it('lista entradas e saídas do mais recente para o mais antigo', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app, 'Ana');
    const bia = await registerCustomer(app, 'Bia');
    await request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: bia.accountNumber, amountCents: 1_000 });
    await request(app).post('/transfers').set(auth(bia.token)).send({ toAccountNumber: ana.accountNumber, amountCents: 300 });

    const res = await request(app).get('/accounts/me/statement').set(auth(ana.token)).expect(200);
    expect(res.body.items.map((i: { direction: string; amountCents: number }) => [i.direction, i.amountCents])).toEqual([
      ['in', 300],
      ['out', 1_000],
      ['in', 100_000], // crédito de boas-vindas
    ]);
    expect(res.body.items[0].counterpart.name).toBe('Bia');
  });
});
