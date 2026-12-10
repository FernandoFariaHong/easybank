import { expect, test } from '@playwright/test';
import { confirmPin, createCustomerViaApi, loginViaUi } from './helpers';

test('extrato abre o comprovante do lançamento', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  await loginViaUi(page, ana.email);
  await page.getByRole('link', { name: 'Ver extrato completo' }).click();
  await expect(page.getByRole('heading', { name: 'Extrato' })).toBeVisible();
  await page.locator('.statement-link').first().click();
  await expect(page.getByTestId('receipt-amount')).toHaveText(/1\.000,00/);
  await expect(page.getByText('Autenticação')).toBeVisible();
});

test('esconder valores troca o saldo por pontos', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  await loginViaUi(page, ana.email);
  await page.getByRole('button', { name: /Esconder valores/ }).click();
  await expect(page.getByTestId('balance')).toHaveText('R$ ••••');
});

test('senha de transação errada não envia o Pix', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  const bruno = await createCustomerViaApi(request, 'Bruno');
  await loginViaUi(page, ana.email);
  await page.goto('/transferir');
  await page.getByLabel('Chave Pix (e-mail ou aleatória)').fill(bruno.email);
  await page.getByLabel('Valor (R$)').fill('10,00');
  await page.getByRole('button', { name: 'Transferir' }).click();
  await confirmPin(page, '1111');
  await expect(page.getByRole('dialog')).toContainText(/incorreta|errada/i);
});

test('cartão: bloquear e desbloquear', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  await loginViaUi(page, ana.email);
  await page.goto('/cartao');
  await page.getByRole('button', { name: 'Bloquear cartão' }).click();
  await expect(page.getByRole('status')).toContainText('Cartão bloqueado');
  await page.getByRole('button', { name: 'Desbloquear cartão' }).click();
  await expect(page.getByRole('status')).toContainText('desbloqueado');
});

test('agendamento de Pix aparece na lista', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  const bruno = await createCustomerViaApi(request, 'Bruno');
  await loginViaUi(page, ana.email);
  await page.goto('/agendamentos');
  await page.getByLabel('Chave Pix (e-mail ou aleatória)').fill(bruno.email);
  await page.getByLabel('Valor (R$)').fill('25,00');
  await page.getByRole('button', { name: 'Agendar' }).click();
  await confirmPin(page);
  await expect(page.getByRole('status')).toContainText('Agendado para');
  await expect(page.getByLabel('Meus agendamentos')).toContainText('Bruno');
});
