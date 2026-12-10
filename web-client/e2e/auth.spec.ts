import { expect, test } from '@playwright/test';
import { createCustomerViaApi, loginViaUi, PASSWORD, PIN, uniqueEmail } from './helpers';

test('cliente abre conta e vê o saldo de boas-vindas', async ({ page }) => {
  await page.goto('/cadastro');
  await page.getByLabel('Nome completo').fill('Marina Teste');
  await page.getByLabel('E-mail').fill(uniqueEmail('marina'));
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.getByLabel('Senha de transação').fill(PIN);
  await page.getByRole('button', { name: 'Criar conta' }).click();

  // Primeiro teste da rodada: o Vite ainda pode estar compilando as páginas
  await expect(page.getByTestId('balance')).toHaveText(/R\$\s?1\.000,00/, { timeout: 15_000 });
  await expect(page.getByLabel('Extrato')).toContainText('1.000,00');
});

test('login com senha errada mostra mensagem de erro', async ({ page, request }) => {
  const user = await createCustomerViaApi(request, 'Paulo');
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(user.email);
  await page.getByLabel('Senha', { exact: true }).fill('SenhaErrada1');
  await page.getByRole('button', { name: 'Entrar' }).click();

  await expect(page.getByRole('alert')).toHaveText('E-mail ou senha incorretos.');
  await expect(page).toHaveURL(/\/login$/);
});

test('páginas internas exigem login e o botão Sair encerra a sessão', async ({ page, request }) => {
  await page.goto('/transferir');
  await expect(page).toHaveURL(/\/login$/);

  const user = await createCustomerViaApi(request, 'Rita');
  await loginViaUi(page, user.email);
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
});
