// Gera os prints do README com o projeto rodando no Docker Compose (docker compose up -d --build)
// Uso: node scripts/screenshots.mjs
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const CLIENT = 'http://localhost:8080';
const MANAGER = 'http://localhost:8081';
const OUT = '../docs/screenshots';
const PASSWORD = 'Senha123';

const api = async (path, body, token) => {
  const res = await fetch(`${CLIENT}/api${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
};

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR' });

// Cenário: cliente faz vários Pix pequenos e depois um valor alto para alguém novo → cai em análise
const stamp = Date.now().toString(36);
const camila = await api('/auth/register', { name: 'Camila Rocha', email: `camila.${stamp}@easybank.dev`, password: PASSWORD });
const diego = await api('/auth/register', { name: 'Diego Martins', email: `diego.${stamp}@easybank.dev`, password: PASSWORD });
const lucas = await api('/auth/register', { name: 'Lucas Prado', email: `lucas.${stamp}@easybank.dev`, password: PASSWORD });
const diegoAcc = await api('/accounts/me', undefined, diego.token);
const lucasAcc = await api('/accounts/me', undefined, lucas.token);
for (const [amount, description] of [[3500, 'Café'], [4200, 'Almoço'], [2000, 'Uber'], [5000, 'Cinema'], [1800, 'Padaria']]) {
  await api('/transfers', { toAccountNumber: diegoAcc.number, amountCents: amount, description }, camila.token);
}
await api('/transfers', { toAccountNumber: lucasAcc.number, amountCents: 60000, description: 'Notebook usado' }, camila.token);

// 1) Login do cliente
await page.goto(`${CLIENT}/login`);
await page.screenshot({ path: `${OUT}/01-login.png` });

// 2) Início com saldo e extrato
await page.getByLabel('E-mail').fill(camila.user.email);
await page.getByLabel('Senha').fill(PASSWORD);
await page.getByRole('button', { name: 'Entrar' }).click();
await page.getByTestId('balance').waitFor();
await page.screenshot({ path: `${OUT}/02-cliente-inicio.png` });

// 3) Tela de Pix preenchida
await page.getByRole('link', { name: 'Transferir ou Pix' }).click();
await page.getByLabel('Chave Pix (e-mail)').fill(diego.user.email);
await page.getByLabel('Valor (R$)').fill('25,90');
await page.getByLabel('Descrição (opcional)').fill('Açaí');
await page.screenshot({ path: `${OUT}/03-cliente-pix.png` });

// 4) Painel do gerente: fila de análise
await page.goto(`${MANAGER}/login`);
await page.getByLabel('E-mail').fill('gerente@easybank.dev');
await page.getByLabel('Senha').fill(PASSWORD);
await page.getByRole('button', { name: 'Entrar' }).click();
await page.getByRole('heading', { name: 'Transações em análise' }).waitFor();
await page.getByRole('row').filter({ hasText: 'Camila Rocha' }).first().waitFor();
await page.screenshot({ path: `${OUT}/04-gerente-analise.png` });

// 5) Painel do gerente: clientes
await page.getByRole('link', { name: 'Clientes' }).click();
await page.getByRole('table', { name: 'Clientes' }).waitFor();
await page.screenshot({ path: `${OUT}/05-gerente-clientes.png` });

// 6) Documentação automática do antifraude
await page.goto('http://localhost:8000/docs');
await page.getByText('/score').first().waitFor();
await page.screenshot({ path: `${OUT}/06-antifraude-docs.png` });

await browser.close();
console.log('Prints salvos em docs/screenshots');
