import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { buildApp, useTestDatabase } from '../helpers.js';

useTestDatabase();
const app = buildApp();

describe('POST /auth/register', () => {
  it('cria usuário, conta com saldo de boas-vindas e devolve token', async () => {
    const res = await request(app)
      .post('/auth/register')
      .send({ name: 'Maria', email: 'Maria@Teste.dev', password: 'Senha123' })
      .expect(201);

    expect(res.body.user).toMatchObject({ name: 'Maria', email: 'maria@teste.dev', role: 'customer' });
    expect(res.body.user).not.toHaveProperty('password_hash');
    expect(res.body.token).toEqual(expect.any(String));

    const me = await request(app).get('/accounts/me').set('Authorization', `Bearer ${res.body.token}`).expect(200);
    expect(me.body).toMatchObject({ balanceCents: 100_000, status: 'active' });
    expect(me.body.number).toMatch(/^\d{6}$/);
  });

  it('recusa e-mail duplicado', async () => {
    const body = { name: 'João', email: 'joao@teste.dev', password: 'Senha123' };
    await request(app).post('/auth/register').send(body).expect(201);
    const res = await request(app).post('/auth/register').send(body).expect(409);
    expect(res.body.error.code).toBe('EMAIL_IN_USE');
  });

  it('valida os campos e aponta o que está errado', async () => {
    const res = await request(app).post('/auth/register').send({ name: 'X', email: 'invalido', password: '123' }).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(Object.keys(res.body.error.details)).toEqual(expect.arrayContaining(['name', 'email', 'password']));
  });

  it('responde 400 para JSON malformado', async () => {
    const res = await request(app).post('/auth/register').set('content-type', 'application/json').send('{oops').expect(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });
});

describe('POST /auth/login', () => {
  it('faz login com credenciais corretas', async () => {
    await request(app).post('/auth/register').send({ name: 'Lia', email: 'lia@teste.dev', password: 'Senha123' });
    const res = await request(app).post('/auth/login').send({ email: 'lia@teste.dev', password: 'Senha123' }).expect(200);
    expect(res.body.token).toEqual(expect.any(String));
  });

  it('dá a mesma resposta para senha errada e e-mail inexistente', async () => {
    await request(app).post('/auth/register').send({ name: 'Lia', email: 'lia@teste.dev', password: 'Senha123' });
    const wrongPassword = await request(app).post('/auth/login').send({ email: 'lia@teste.dev', password: 'Errada123' });
    const unknownEmail = await request(app).post('/auth/login').send({ email: 'nao@existe.dev', password: 'Senha123' });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
  });
});

describe('rotas protegidas', () => {
  it('exigem token', async () => {
    const res = await request(app).get('/accounts/me').expect(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('recusam token adulterado', async () => {
    await request(app).get('/accounts/me').set('Authorization', 'Bearer abc.def.ghi').expect(401);
  });
});
