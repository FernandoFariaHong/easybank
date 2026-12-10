import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';
import { auth, balanceOf, buildApp, createManager, DAYTIME, fakeRisk, registerCustomer, setBalance, TEST_PIN, useTestDatabase } from '../helpers.js';

useTestDatabase();

describe('livro-razão', () => {
  it('todo movimento fecha em zero e cada saldo bate com a soma das linhas', async () => {
    const app = buildApp(fakeRisk(90));
    const ana = await registerCustomer(app, 'Ana');
    const bia = await registerCustomer(app, 'Bia');
    const manager = await createManager(app);
    // Pix em análise (valor retido) e depois rejeitado (valor devolvido)
    const tx = await request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: bia.accountNumber, amountCents: 5_000 }).expect(201);
    await request(app).post(`/manager/transactions/${tx.body.id}/reject`).set('Authorization', `Bearer ${manager.token}`).expect(200);
    const box = await request(app).post('/savings').set(auth(ana.token)).send({ name: 'Viagem' }).expect(201);
    await request(app).post(`/savings/${box.body.id}/deposit`).set(auth(ana.token)).send({ amountCents: 2_000 }).expect(200);

    const check = await request(app).get('/manager/ledger/check').set('Authorization', `Bearer ${manager.token}`).expect(200);
    expect(check.body).toMatchObject({ ok: true, sumOfAllLinesCents: 0, mismatches: [] });
    expect(await balanceOf(ana.accountId)).toBe(100_000 - 2_000);

    const statement = await request(app).get('/accounts/me/statement').set(auth(ana.token)).expect(200);
    expect(statement.body.items.map((i: { type: string; direction: string }) => `${i.type}:${i.direction}`)).toEqual([
      'savings:out',
      'refund:in',
      'transfer:out',
      'bonus:in',
    ]);
  });

  it('o banco recusa mudar o saldo sem lançamento, e o livro-razão não aceita apagar nem alterar', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app, 'Ana');
    await expect(pool.query('UPDATE accounts SET balance_cents = 1 WHERE id = $1', [ana.accountId])).rejects.toThrow(/livro-razão/);
    await expect(pool.query('DELETE FROM ledger_lines')).rejects.toThrow(/só aceita inclusões/);
    await expect(pool.query('UPDATE audit_log SET action = $1', ['x'])).rejects.toThrow(/só aceita inclusões/);
  });
});

describe('extrato com filtros e comprovante', () => {
  it('filtra por tipo, direção e busca, e mostra o comprovante de um lançamento', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app, 'Ana');
    const bia = await registerCustomer(app, 'Bia');
    await request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: bia.accountNumber, amountCents: 700, description: 'Almoço' });
    const example = await request(app).get('/payments/boleto/example').set(auth(ana.token));
    await request(app).post('/payments/boleto').set(auth(ana.token)).send({ code: example.body.code, description: 'Conta de água' }).expect(201);

    const onlyBoleto = await request(app).get('/accounts/me/statement?type=boleto').set(auth(ana.token)).expect(200);
    expect(onlyBoleto.body.items).toHaveLength(1);
    const outs = await request(app).get('/accounts/me/statement?direction=out').set(auth(ana.token)).expect(200);
    expect(outs.body.items).toHaveLength(2);
    const search = await request(app).get('/accounts/me/statement?q=bia').set(auth(ana.token)).expect(200);
    expect(search.body.items).toHaveLength(1);

    const receipt = await request(app).get(`/accounts/me/statement/${search.body.items[0].id}`).set(auth(ana.token)).expect(200);
    expect(receipt.body).toMatchObject({ amountCents: 700, description: 'Almoço', from: { name: 'Ana' }, to: { name: 'Bia' } });
    expect(receipt.body.authentication).toMatch(/^[0-9A-F]{32}$/);
    // Bia não vê o lançamento da Ana
    await request(app).get(`/accounts/me/statement/${search.body.items[0].id}`).set(auth(bia.token)).expect(404);
  });
});

describe('senha de transação', () => {
  it('exige a senha, bloqueia depois de 3 erros e quem não criou precisa criar', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app, 'Ana');
    const bia = await registerCustomer(app, 'Bia');
    const send = (pin?: string) =>
      request(app)
        .post('/transfers')
        .set({ Authorization: `Bearer ${ana.token}`, ...(pin ? { 'X-Transaction-Pin': pin } : {}) })
        .send({ toAccountNumber: bia.accountNumber, amountCents: 100 });

    expect((await send()).body.error.code).toBe('PIN_REQUIRED');
    expect((await send('1111')).body.error).toMatchObject({ code: 'PIN_INVALID', details: { attemptsLeft: 2 } });
    await send('1112');
    expect((await send('1113')).status).toBe(423);
    expect((await send(TEST_PIN)).body.error.code).toBe('PIN_LOCKED'); // bloqueada mesmo com a senha certa
    expect(await balanceOf(ana.accountId)).toBe(100_000);

    const semPin = await request(app).post('/auth/register').send({ name: 'Caio', email: 'caio@teste.dev', password: 'Senha123' }).expect(201);
    const res = await request(app).post('/payments/recharge').set(auth(semPin.body.token)).send({ operator: 'Vivo', phone: '11987654321', amountCents: 2_000 });
    expect(res.status).toBe(428);
    await request(app).put('/auth/pin').set(auth(semPin.body.token)).send({ password: 'Senha123', pin: '1234' }).expect(422); // fácil demais
    await request(app).put('/auth/pin').set(auth(semPin.body.token)).send({ password: 'Senha123', pin: TEST_PIN }).expect(204);
    await request(app).post('/payments/recharge').set(auth(semPin.body.token)).send({ operator: 'Vivo', phone: '11987654321', amountCents: 2_000 }).expect(201);
  });
});

describe('limites de Pix', () => {
  it('respeita o limite noturno e o cliente pode reduzir sem senha, mas aumentar pede a senha', async () => {
    const night = createApp({ riskClient: fakeRisk(0), riskThreshold: 70, now: () => new Date('2026-12-08T02:00:00Z') }); // 23h
    const ana = await registerCustomer(night, 'Ana');
    const bia = await registerCustomer(night, 'Bia');
    await setBalance(ana.accountId, 500_000);
    await request(night).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: bia.accountNumber, amountCents: 60_000 }).expect(201);
    const over = await request(night).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: bia.accountNumber, amountCents: 40_001 }).expect(422);
    expect(over.body.error).toMatchObject({ code: 'LIMIT_EXCEEDED', details: { period: 'night', leftCents: 40_000 } });

    await request(night).patch('/pix/limits').set({ Authorization: `Bearer ${ana.token}` }).send({ dayCents: 100_000, nightCents: 50_000 }).expect(200);
    const up = await request(night).patch('/pix/limits').set({ Authorization: `Bearer ${ana.token}` }).send({ dayCents: 100_000, nightCents: 90_000 });
    expect(up.body.error.code).toBe('PIN_REQUIRED');
    await request(night).patch('/pix/limits').set(auth(ana.token)).send({ dayCents: 100_000, nightCents: 90_000 }).expect(200);
  });
});

describe('acesso', () => {
  it('bloqueia o login depois de 5 senhas erradas e avisa o cliente', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app, 'Ana');
    for (let i = 0; i < 4; i += 1) {
      await request(app).post('/auth/login').send({ email: ana.email, password: 'errada123' }).expect(401);
    }
    const locked = await request(app).post('/auth/login').send({ email: ana.email, password: 'errada123' }).expect(423);
    expect(locked.body.error.code).toBe('LOGIN_LOCKED');
    await request(app).post('/auth/login').send({ email: ana.email, password: 'Senha123' }).expect(423);
    const notes = await request(app).get('/notifications').set(auth(ana.token)).expect(200);
    expect(notes.body.items[0].title).toBe('Acesso bloqueado');
  });

  it('esqueci a senha: código pela caixa de e-mail, nova senha e sessões antigas encerradas', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app, 'Ana');
    await request(app).post('/auth/forgot-password').send({ email: ana.email }).expect(202);
    await request(app).post('/auth/forgot-password').send({ email: 'ninguem@teste.dev' }).expect(202); // mesma resposta
    const mail = await request(app).get(`/auth/demo-mailbox?email=${ana.email}`).expect(200);
    const code = /(\d{6})/.exec(mail.body[0].body)![1];

    const wrong = code === '000000' ? '111111' : '000000';
    await request(app).post('/auth/reset-password').send({ email: ana.email, code: wrong, password: 'NovaSenha9' }).expect(422);
    await request(app).post('/auth/reset-password').send({ email: ana.email, code, password: 'NovaSenha9' }).expect(204);
    await request(app).post('/auth/reset-password').send({ email: ana.email, code, password: 'OutraSenha9' }).expect(422); // código usado

    await request(app).get('/accounts/me').set(auth(ana.token)).expect(401); // token antigo derrubado
    await request(app).post('/auth/login').send({ email: ana.email, password: 'NovaSenha9' }).expect(200);
  });

  it('limita tentativas de login por IP', async () => {
    const app = createApp({ riskClient: fakeRisk(0), now: DAYTIME, rateLimits: true });
    for (let i = 0; i < 20; i += 1) await request(app).post('/auth/login').send({ email: 'x@teste.dev', password: 'x' });
    const res = await request(app).post('/auth/login').send({ email: 'x@teste.dev', password: 'x' }).expect(429);
    expect(res.headers['retry-after']).toBeDefined();
  });

  it('perfil, renovação de sessão e ID de requisição', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app, 'Ana');
    const me = await request(app).get('/auth/me').set(auth(ana.token)).set('X-Request-Id', 'teste-1234-abcd').expect(200);
    expect(me.headers['x-request-id']).toBe('teste-1234-abcd');
    expect(me.body).toMatchObject({ name: 'Ana', hasTransactionPin: true, account: { branch: '0001' }, pixLimits: { dayCents: 500_000 } });
    await request(app).patch('/auth/me').set(auth(ana.token)).send({ name: 'Ana Paula' }).expect(200);
    const refreshed = await request(app).post('/auth/refresh').set(auth(ana.token)).expect(200);
    expect(refreshed.body.user.name).toBe('Ana Paula');
  });
});

describe('notificações e auditoria', () => {
  it('quem recebe Pix é avisado e a ação fica registrada na auditoria', async () => {
    const app = buildApp();
    const ana = await registerCustomer(app, 'Ana');
    const bia = await registerCustomer(app, 'Bia');
    const manager = await createManager(app);
    await request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: bia.accountNumber, amountCents: 1_234 }).expect(201);

    const notes = await request(app).get('/notifications').set(auth(bia.token)).expect(200);
    expect(notes.body).toMatchObject({ unread: 1, items: [{ title: expect.stringContaining('12,34'), body: 'Transferência de Ana' }] });
    await request(app).post('/notifications/read').set(auth(bia.token)).send({}).expect(204);
    expect((await request(app).get('/notifications').set(auth(bia.token))).body.unread).toBe(0);

    const log = await request(app).get('/manager/audit?action=transfer').set('Authorization', `Bearer ${manager.token}`).expect(200);
    expect(log.body[0]).toMatchObject({ action: 'transfer.sent', actor: { name: 'Ana' }, metadata: { amountCents: 1_234 } });
    await request(app).get('/manager/audit').set(auth(ana.token)).expect(403);
  });
});

describe('contatos e agendamentos', () => {
  it('lista contatos recentes, marca favorito e executa um Pix agendado uma única vez', async () => {
    let today = '2026-12-07';
    const app = createApp({ riskClient: fakeRisk(0), now: DAYTIME, today: () => today });
    const ana = await registerCustomer(app, 'Ana');
    const bia = await registerCustomer(app, 'Bia');
    const manager = await createManager(app);
    await request(app).post('/transfers').set(auth(ana.token)).send({ toAccountNumber: bia.accountNumber, amountCents: 100 }).expect(201);
    await request(app).put(`/pix/favorites/${bia.accountNumber}`).set(auth(ana.token)).expect(204);
    const contacts = await request(app).get('/pix/contacts').set(auth(ana.token)).expect(200);
    expect(contacts.body).toEqual([expect.objectContaining({ name: 'Bia', favorite: true, times: 1 })]);

    await request(app).post('/scheduled').set(auth(ana.token)).send({ kind: 'transfer', toAccountNumber: bia.accountNumber, amountCents: 5_000, runOn: today }).expect(422);
    const created = await request(app)
      .post('/scheduled')
      .set(auth(ana.token))
      .send({ kind: 'transfer', toAccountNumber: bia.accountNumber, amountCents: 5_000, runOn: '2026-12-10', monthly: true })
      .expect(201);
    expect(created.body).toMatchObject({ targetName: 'Bia', status: 'scheduled' });

    const run = () => request(app).post('/manager/scheduled/run').set('Authorization', `Bearer ${manager.token}`).expect(200);
    expect((await run()).body.executed).toBe(0); // ainda não chegou o dia
    today = '2026-12-10';
    expect((await run()).body.executed).toBe(1);
    expect((await run()).body.executed).toBe(0); // mensal: foi para 10/01
    expect(await balanceOf(bia.accountId)).toBe(100_000 + 100 + 5_000);
    const list = await request(app).get('/scheduled').set(auth(ana.token)).expect(200);
    expect(list.body[0]).toMatchObject({ runOn: '2027-01-10', status: 'scheduled' });
    await request(app).delete(`/scheduled/${created.body.id}`).set(auth(ana.token)).expect(204);
  });
});

describe('cartão', () => {
  it('bloqueia, ajusta limite, gera cartão virtual válido e parcela a fatura fechada', async () => {
    const app = createApp({ riskClient: fakeRisk(0), now: DAYTIME, today: () => '2026-12-05' });
    const ana = await registerCustomer(app, 'Ana');
    const card = await request(app).get('/card').set(auth(ana.token)).expect(200);
    await pool.query(
      `INSERT INTO card_purchases (card_id, merchant, category, amount_cents, invoice_month)
       SELECT id, 'Mercado', 'Mercado', 100000, '2026-12-01' FROM credit_cards`,
    );

    await request(app).patch('/card').set(auth(ana.token)).send({ limitCents: 50_000 }).expect(422); // menor que o usado
    const lowered = await request(app).patch('/card').set(auth(ana.token)).send({ limitCents: 150_000 }).expect(200);
    expect(lowered.body).toMatchObject({ limitCents: 150_000, availableCents: 50_000 });
    await request(app).patch('/card').set(auth(ana.token)).send({ limitCents: card.body.maxLimitCents + 1 }).expect(422);

    await request(app).patch('/card').set(auth(ana.token)).send({ blocked: true }).expect(200);
    await request(app).post('/card/virtual').set(auth(ana.token)).expect(422);
    await request(app).patch('/card').set(auth(ana.token)).send({ blocked: false }).expect(200);
    const virtual = await request(app).post('/card/virtual').set(auth(ana.token)).expect(201);
    expect(virtual.body.number).toMatch(/^6\d{15}$/);
    const digits = [...virtual.body.number].map(Number).reverse();
    const luhn = digits.reduce((s, d, i) => s + (i % 2 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : d), 0);
    expect(luhn % 10).toBe(0);
    expect((await request(app).get('/card').set(auth(ana.token))).body.virtual).toEqual({ last4: virtual.body.number.slice(-4), expiry: virtual.body.expiry });

    const options = await request(app).get('/card/invoices/2026-12-01/installments').set(auth(ana.token)).expect(200);
    const six = options.body.find((o: { count: number }) => o.count === 6);
    expect(six.installmentCents).toBeGreaterThan(100_000 / 6);
    await request(app).post('/card/invoices/2026-12-01/installments').set(auth(ana.token)).send({ count: 6 }).expect(200);
    const dec = await request(app).get('/card/invoices/2026-12-01').set(auth(ana.token)).expect(200);
    expect(dec.body.status).toBe('paid');
    const jan = await request(app).get('/card/invoices/2027-01-01').set(auth(ana.token)).expect(200);
    expect(jan.body.purchases[0]).toMatchObject({ category: 'Parcelamento', installment: { number: 1, total: 6 }, amountCents: six.installmentCents });
    expect(await balanceOf(ana.accountId)).toBe(100_000); // parcelar não tira dinheiro da conta
  });
});

describe('documentação e saúde', () => {
  it('serve o OpenAPI e confere o banco no /health', async () => {
    const app = buildApp();
    const spec = await request(app).get('/openapi.json').expect(200);
    expect(spec.body.openapi).toBe('3.1.0');
    expect(Object.keys(spec.body.paths).length).toBeGreaterThan(40);
    await request(app).get('/docs').expect(200).expect('content-type', /html/);
    expect((await request(app).get('/health').expect(200)).body).toMatchObject({ status: 'ok', database: 'ok' });
  });
});
