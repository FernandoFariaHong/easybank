import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { API_URL } from '../playwright.config';

const PASSWORD = 'Senha123';
export const MANAGER_EMAIL = 'gerente@easybank.dev'; // criado pelo seed

let seq = 0;
/** Nome único por teste, para achar a linha certa na tabela mesmo com dados de outros testes. */
export function uniqueName(base: string): string {
  seq += 1;
  return `${base} ${Date.now().toString(36)}${seq}`;
}

export async function createCustomer(request: APIRequestContext, name: string) {
  const email = `${name.toLowerCase().replace(/\s+/g, '.')}@e2e.dev`;
  const res = await request.post(`${API_URL}/auth/register`, { data: { name, email, password: PASSWORD } });
  expect(res.ok()).toBeTruthy();
  const { token } = await res.json();
  const account = await (await request.get(`${API_URL}/accounts/me`, { headers: { authorization: `Bearer ${token}` } })).json();
  return { name, email, token: token as string, accountNumber: account.number as string };
}

/** Faz uma transferência pela API; no ambiente de teste ela sempre cai em análise. */
export async function transfer(request: APIRequestContext, fromToken: string, toAccountNumber: string, amountCents: number) {
  const res = await request.post(`${API_URL}/transfers`, {
    headers: { authorization: `Bearer ${fromToken}` },
    data: { toAccountNumber, amountCents },
  });
  expect(res.status()).toBe(201);
  expect((await res.json()).status).toBe('pending_review');
}

export async function balanceOf(request: APIRequestContext, token: string): Promise<number> {
  const res = await request.get(`${API_URL}/accounts/me`, { headers: { authorization: `Bearer ${token}` } });
  return (await res.json()).balanceCents;
}

export async function loginAsManager(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(MANAGER_EMAIL);
  await page.getByLabel('Senha').fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: 'Transações em análise' })).toBeVisible();
}
