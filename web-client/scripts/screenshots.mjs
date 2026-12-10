// Gera os prints do README.
// Docker Compose: node scripts/screenshots.mjs
// Modo dev:       CLIENT_URL=http://localhost:5173 MANAGER_URL=http://localhost:4200 API_URL=http://localhost:3000 node scripts/screenshots.mjs
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

const CLIENT = process.env.CLIENT_URL ?? 'http://localhost:8080';
const MANAGER = process.env.MANAGER_URL ?? 'http://localhost:8081';
const ANTIFRAUD = process.env.ANTIFRAUD_URL ?? 'http://localhost:8000';
const OUT = '../docs/screenshots';
const PASSWORD = 'Senha123';
const PIN = '2580';

const api = async (path, body, token) => {
  const res = await fetch(`${CLIENT}/api${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-transaction-pin': PIN, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json();
};

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR' });

// Cenário: cliente faz vários Pix pequenos e depois um valor alto para alguém novo → cai em análise
const stamp = Date.now().toString(36);
const camila = await api('/auth/register', { name: 'Camila Rocha', email: `camila.${stamp}@easybank.dev`, password: PASSWORD, transactionPin: PIN });
const diego = await api('/auth/register', { name: 'Diego Martins', email: `diego.${stamp}@easybank.dev`, password: PASSWORD, transactionPin: PIN });
const lucas = await api('/auth/register', { name: 'Lucas Prado', email: `lucas.${stamp}@easybank.dev`, password: PASSWORD, transactionPin: PIN });
const diegoAcc = await api('/accounts/me', undefined, diego.token);
const lucasAcc = await api('/accounts/me', undefined, lucas.token);
for (const [amount, description] of [[3500, 'Café'], [4200, 'Almoço'], [2000, 'Uber'], [5000, 'Cinema'], [1800, 'Padaria']]) {
  await api('/transfers', { toAccountNumber: diegoAcc.number, amountCents: amount, description }, camila.token);
}
const big = await api('/transfers', { toAccountNumber: lucasAcc.number, amountCents: 60000, description: 'Notebook usado' }, camila.token);
console.log('Pix alto:', big.status ?? big.error?.code);

// 1) Login do cliente
await page.goto(`${CLIENT}/login`);
await page.screenshot({ path: `${OUT}/01-login.png` });

// 2) Início com saldo e extrato
await page.getByLabel('E-mail').fill(camila.user.email);
await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
await page.getByRole('button', { name: 'Entrar' }).click();
await page.getByTestId('balance').waitFor();
await page.waitForTimeout(1200); // contagem animada do saldo
await page.screenshot({ path: `${OUT}/02-cliente-inicio.png` });

// 3) Pix com contatos e a janela da senha de transação
await page.getByRole('link', { name: 'Transferir ou Pix' }).click();
await page.getByLabel('Chave Pix (e-mail ou aleatória)').fill(diego.user.email);
await page.getByLabel('Valor (R$)').fill('25,90');
await page.getByLabel('Descrição (opcional)').fill('Açaí');
await page.getByRole('button', { name: 'Transferir' }).click();
await page.getByLabel('Digite os 4 números').fill('25');
await page.waitForTimeout(800); // fim da animação da janela
await page.screenshot({ path: `${OUT}/03-cliente-pix.png` });
await page.getByRole('button', { name: 'Cancelar' }).click();

// 7) Extrato com filtros e 8) comprovante
await page.goto(`${CLIENT}/extrato`);
await page.locator('.statement-link').first().waitFor();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/07-cliente-extrato.png` });
await page.locator('.statement-link').first().click();
await page.getByTestId('receipt-amount').waitFor();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/08-cliente-comprovante.png` });

// 9) Cartão no tema escuro
await page.goto(`${CLIENT}/cartao`);
await page.getByTestId('card-available').waitFor();
await page.getByRole('button', { name: 'Usar tema escuro' }).click();
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/09-cliente-cartao-escuro.png` });
await page.getByRole('button', { name: 'Usar tema claro' }).click();

// 10) Celular
const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'pt-BR', isMobile: true, deviceScaleFactor: 2 });
await phone.goto(`${CLIENT}/login`);
await phone.getByLabel('E-mail').fill(camila.user.email);
await phone.getByLabel('Senha', { exact: true }).fill(PASSWORD);
await phone.getByRole('button', { name: 'Entrar' }).click();
await phone.getByTestId('balance').waitFor();
await phone.waitForTimeout(1200);
await phone.screenshot({ path: `${OUT}/10-cliente-celular.png` });
await phone.close();

// 4) Painel do gerente: fila de análise
await page.goto(`${MANAGER}/login`);
await page.getByLabel('E-mail').fill('gerente@easybank.dev');
await page.getByLabel('Senha').fill(PASSWORD);
await page.getByRole('button', { name: 'Entrar' }).click();
await page.getByRole('heading', { name: 'Visão geral' }).waitFor();
await page.getByText('Tudo certo').waitFor();
await page.screenshot({ path: `${OUT}/11-gerente-visao-geral.png` });
await page.getByRole('link', { name: 'Em análise', exact: true }).click();
await page.getByRole('heading', { name: 'Transações em análise' }).waitFor();
// Com o antifraude no ar, o Pix alto da Camila aparece aqui; sem ele, a fila pode estar vazia
await page.getByRole('row').filter({ hasText: 'Camila Rocha' }).first().waitFor({ timeout: 4000 }).catch(() => undefined);
await page.screenshot({ path: `${OUT}/04-gerente-analise.png` });

// 5) Painel do gerente: clientes
await page.getByRole('link', { name: 'Clientes', exact: true }).click();
await page.getByRole('table', { name: 'Clientes' }).waitFor();
await page.screenshot({ path: `${OUT}/05-gerente-clientes.png` });

// 12) Auditoria
await page.getByRole('link', { name: 'Auditoria' }).click();
await page.getByRole('table', { name: 'Registros de auditoria' }).waitFor();
await page.screenshot({ path: `${OUT}/12-gerente-auditoria.png` });

// 13) Documentação da API (Swagger)
await page.goto(`${process.env.API_URL ?? `${CLIENT}/api`}/docs`);
await page.getByText('/transfers').first().waitFor();
await page.screenshot({ path: `${OUT}/13-api-docs.png` });

// 6) Documentação automática do antifraude (se estiver no ar)
try {
  await page.goto(`${ANTIFRAUD}/docs`, { timeout: 5000 });
  await page.getByText('/score').first().waitFor({ timeout: 5000 });
  await page.screenshot({ path: `${OUT}/06-antifraude-docs.png` });
} catch {
  console.log('Antifraude fora do ar: print 06 mantido');
}

await browser.close();
console.log('Prints salvos em docs/screenshots');
