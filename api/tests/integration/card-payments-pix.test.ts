import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { buildBoleto } from '../../src/modules/payments/boleto.rules.js';
import { fixedCdi } from '../../src/modules/savings/cdi.js';
import { balanceOf, fakeRisk, registerCustomer, useTestDatabase, auth } from '../helpers.js';

useTestDatabase();

const app = createApp({ riskClient: fakeRisk(0), cdi: fixedCdi(13.65), today: () => '2026-12-05' });

async function addPurchase(token: string, amountCents: number, invoiceMonth: string) {
  await request(app).get('/card').set(auth(token)).expect(200); // cria o cartão
  await pool.query(
    `INSERT INTO card_purchases (card_id, merchant, category, amount_cents, invoice_month)
     SELECT c.id, 'Loja Teste', 'Compras', $2, $3 FROM credit_cards c
       JOIN accounts a ON a.id = c.account_id JOIN users u ON u.id = a.user_id WHERE u.email = $1`,
    [(await pool.query('SELECT email FROM users ORDER BY created_at DESC LIMIT 1')).rows[0].email, amountCents, invoiceMonth],
  );
}

describe('cartão de crédito', () => {
  it('conta nova ganha cartão com limite e fatura aberta vazia', async () => {
    const ana = await registerCustomer(app);
    const res = await request(app).get('/card').set(auth(ana.token)).expect(200);
    expect(res.body).toMatchObject({ limitCents: 200_000, availableCents: 200_000, openMonth: '2027-01-01' });
    expect(res.body.invoices[0]).toMatchObject({ month: '2027-01-01', status: 'open', totalCents: 0 });
  });

  it('paga a fatura fechada com o saldo e libera o limite', async () => {
    const ana = await registerCustomer(app);
    await addPurchase(ana.token, 30_000, '2026-12-01');

    let card = await request(app).get('/card').set(auth(ana.token)).expect(200);
    expect(card.body.availableCents).toBe(170_000);
    const dec = card.body.invoices.find((i: { month: string }) => i.month === '2026-12-01');
    expect(dec).toMatchObject({ status: 'closed', remainingCents: 30_000 });

    const above = await request(app).post('/card/invoices/2026-12-01/pay').set(auth(ana.token)).send({ amountCents: 30_001 }).expect(422);
    expect(above.body.error.code).toBe('AMOUNT_ABOVE_INVOICE');

    await request(app).post('/card/invoices/2026-12-01/pay').set(auth(ana.token)).send({ amountCents: 10_000 }).expect(200);
    const paid = await request(app).post('/card/invoices/2026-12-01/pay').set(auth(ana.token)).send({ amountCents: 20_000 }).expect(200);
    expect(paid.body).toMatchObject({ status: 'paid', remainingCents: 0, purchases: [{ merchant: 'Loja Teste' }] });
    expect(await balanceOf(ana.accountId)).toBe(70_000);

    card = await request(app).get('/card').set(auth(ana.token)).expect(200);
    expect(card.body.availableCents).toBe(200_000);
    const again = await request(app).post('/card/invoices/2026-12-01/pay').set(auth(ana.token)).send({ amountCents: 1 }).expect(409);
    expect(again.body.error.code).toBe('INVOICE_ALREADY_PAID');

    const statement = await request(app).get('/accounts/me/statement').set(auth(ana.token)).expect(200);
    expect(statement.body.items[0]).toMatchObject({ type: 'card_invoice', direction: 'out', amountCents: 20_000 });
  });
});

describe('boleto e recarga', () => {
  const code = (amountCents: number, dueDate = '2026-12-20') =>
    buildBoleto({ bankCode: '001', amountCents, dueDate, freeField: String(amountCents) + '99' });

  it('mostra o boleto, paga uma vez só e registra no extrato', async () => {
    const ana = await registerCustomer(app);
    const boleto = code(25_000);
    const preview = await request(app).post('/payments/boleto/preview').set(auth(ana.token)).send({ code: boleto }).expect(200);
    expect(preview.body).toMatchObject({ bankCode: '001', amountCents: 25_000, dueDate: '2026-12-20', overdue: false });

    await request(app).post('/payments/boleto').set(auth(ana.token)).send({ code: boleto, description: 'Conta de luz' }).expect(201);
    expect(await balanceOf(ana.accountId)).toBe(75_000);
    const twice = await request(app).post('/payments/boleto').set(auth(ana.token)).send({ code: boleto }).expect(409);
    expect(twice.body.error.code).toBe('BOLETO_ALREADY_PAID');
    expect(await balanceOf(ana.accountId)).toBe(75_000);

    const statement = await request(app).get('/accounts/me/statement').set(auth(ana.token)).expect(200);
    expect(statement.body.items[0]).toMatchObject({ type: 'boleto', counterpart: { name: 'Conta de luz' } });
  });

  it('recusa boleto inválido, vencido ou maior que o saldo', async () => {
    const ana = await registerCustomer(app);
    const invalid = await request(app).post('/payments/boleto').set(auth(ana.token)).send({ code: '123' }).expect(422);
    expect(invalid.body.error.code).toBe('INVALID_BOLETO');
    const overdue = await request(app).post('/payments/boleto').set(auth(ana.token)).send({ code: code(100, '2026-12-01') }).expect(422);
    expect(overdue.body.error.code).toBe('BOLETO_OVERDUE');
    const noFunds = await request(app).post('/payments/boleto').set(auth(ana.token)).send({ code: code(100_001) }).expect(422);
    expect(noFunds.body.error.code).toBe('INSUFFICIENT_FUNDS');
    expect(await balanceOf(ana.accountId)).toBe(100_000);
  });

  it('faz recarga de celular com valor da lista', async () => {
    const ana = await registerCustomer(app);
    await request(app)
      .post('/payments/recharge')
      .set(auth(ana.token))
      .send({ operator: 'Vivo', phone: '(11) 98765-4321', amountCents: 2_000 })
      .expect(201);
    expect(await balanceOf(ana.accountId)).toBe(98_000);
    await request(app)
      .post('/payments/recharge')
      .set(auth(ana.token))
      .send({ operator: 'Vivo', phone: '11987654321', amountCents: 1_234 })
      .expect(400);
    await request(app)
      .post('/payments/recharge')
      .set(auth(ana.token))
      .send({ operator: 'Vivo', phone: '1134567890', amountCents: 2_000 })
      .expect(400);
  });
});

describe('chaves Pix', () => {
  it('cria chave aleatória e recebe Pix por ela', async () => {
    const ana = await registerCustomer(app);
    const bia = await registerCustomer(app);
    const created = await request(app).post('/pix/keys').set(auth(bia.token)).expect(201);
    const random = created.body.keys.find((k: { kind: string }) => k.kind === 'random');
    expect(random.key).toMatch(/^[0-9a-f-]{36}$/);

    await request(app).post('/transfers').set(auth(ana.token)).send({ amountCents: 5_000, pixKey: random.key }).expect(201);
    expect(await balanceOf(bia.accountId)).toBe(105_000);

    await request(app).delete(`/pix/keys/${random.id}`).set(auth(ana.token)).expect(404); // não é dela
    await request(app).delete(`/pix/keys/${random.id}`).set(auth(bia.token)).expect(204);
    const gone = await request(app).post('/transfers').set(auth(ana.token)).send({ amountCents: 5_000, pixKey: random.key }).expect(404);
    expect(gone.body.error.code).toBe('NOT_FOUND');
  });
});
