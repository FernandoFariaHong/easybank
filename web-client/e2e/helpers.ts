import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { API_URL } from '../playwright.config';

export const PASSWORD = 'Senha123';

export function uniqueEmail(prefix: string): string {
  return `${prefix}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@e2e.dev`;
}

/** Cria um cliente direto pela API (mais rápido quando o cadastro não é o foco do teste). */
export async function createCustomerViaApi(request: APIRequestContext, name: string) {
  const email = uniqueEmail(name.toLowerCase());
  const res = await request.post(`${API_URL}/auth/register`, { data: { name, email, password: PASSWORD } });
  expect(res.ok()).toBeTruthy();
  const { token } = await res.json();
  const me = await request.get(`${API_URL}/accounts/me`, { headers: { authorization: `Bearer ${token}` } });
  const account = await me.json();
  return { name, email, accountNumber: account.number as string };
}

export async function loginViaUi(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByTestId('balance')).toBeVisible();
}
