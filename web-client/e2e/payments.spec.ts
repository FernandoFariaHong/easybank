import { expect, test } from '@playwright/test';
import { confirmPin, createCustomerViaApi, loginViaUi } from './helpers';

test('boleto de exemplo: confere o valor, paga e aparece no extrato', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  await loginViaUi(page, ana.email);

  await page.getByRole('link', { name: 'Pagar boleto' }).click();
  await page.getByRole('button', { name: 'Usar boleto de exemplo' }).click();
  await page.getByRole('button', { name: 'Ver boleto' }).click();
  const amount = (await page.getByTestId('boleto-amount').textContent())!;
  await page.getByLabel('Descrição (opcional)').fill('Conta de luz');
  await page.getByRole('button', { name: 'Pagar boleto' }).click();
  await confirmPin(page);
  await expect(page.getByRole('status')).toContainText(`Boleto de ${amount} pago`);

  await page.getByRole('link', { name: 'Início' }).click();
  await expect(page.getByRole('list', { name: 'Extrato' })).toContainText('Boleto pago: Conta de luz');
});

test('recarga de celular desconta do saldo', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  await loginViaUi(page, ana.email);

  await page.getByRole('link', { name: 'Recarga' }).click();
  await page.getByRole('button', { name: 'Claro' }).click();
  await page.getByRole('button', { name: /R\$\s?50,00/ }).click();
  await page.getByLabel('Celular com DDD').fill('(21) 99876-5432');
  await page.getByRole('button', { name: /Recarregar/ }).click();
  await confirmPin(page);
  await expect(page.getByRole('status')).toContainText('Recarga de R$');

  await page.getByRole('link', { name: 'Início' }).click();
  await expect(page.getByTestId('balance')).toHaveText(/950,00/);
});

test('Pix copia e cola: Bruno gera o código com valor e Ana paga', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  const bruno = await createCustomerViaApi(request, 'Bruno');

  await loginViaUi(page, bruno.email);
  await page.getByRole('link', { name: 'Pix', exact: true }).click();
  await page.getByLabel('Valor (opcional, R$)').fill('42,50');
  await expect(page.getByTestId('pix-code')).toContainText('540542.50');
  const code = (await page.getByTestId('pix-code').textContent())!;
  await page.getByRole('button', { name: 'Sair' }).click();

  await loginViaUi(page, ana.email);
  await page.getByRole('link', { name: 'Área Pix' }).click();
  await page.getByLabel('Código Pix').fill(code);
  await page.getByRole('button', { name: 'Ler código' }).click();
  await expect(page.getByRole('form', { name: 'Confirmar Pix' })).toContainText('42,50');
  await page.getByRole('button', { name: 'Pagar Pix' }).click();
  await confirmPin(page);
  await expect(page.getByRole('status')).toContainText('enviado');

  await page.getByRole('link', { name: 'Início' }).click();
  await expect(page.getByTestId('balance')).toHaveText(/957,50/);
});

test('cartão de conta nova: limite livre e fatura aberta sem compras', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  await loginViaUi(page, ana.email);
  await page.getByRole('link', { name: 'Cartão', exact: true }).first().click();
  await expect(page.getByTestId('card-available')).toHaveText(/2\.000,00/);
  await expect(page.getByText('Nenhuma compra nesta fatura.')).toBeVisible();
});
