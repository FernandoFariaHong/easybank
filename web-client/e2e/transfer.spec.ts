import { expect, test } from '@playwright/test';
import { confirmPin, createCustomerViaApi, loginViaUi } from './helpers';

test('Pix: o valor sai de quem envia e aparece no extrato de quem recebe', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  const bruno = await createCustomerViaApi(request, 'Bruno');

  await loginViaUi(page, ana.email);
  await page.getByRole('link', { name: 'Transferir ou Pix' }).click();
  await page.getByLabel('Chave Pix (e-mail ou aleatória)').fill(bruno.email);
  await page.getByLabel('Valor (R$)').fill('150,75');
  await page.getByLabel('Descrição (opcional)').fill('Rachando a pizza');
  await page.getByRole('button', { name: 'Transferir' }).click();
  await confirmPin(page);

  await expect(page.getByRole('status')).toContainText('150,75 enviados com sucesso');
  await page.getByRole('link', { name: 'Voltar ao início' }).click();
  await expect(page.getByTestId('balance')).toHaveText(/849,25/);
  const statement = page.getByRole('list', { name: 'Extrato' });
  await expect(statement).toContainText('Pix para Bruno');
  await expect(statement).toContainText('Rachando a pizza');

  // Bruno entra e vê o crédito
  await page.getByRole('button', { name: 'Sair' }).click();
  await loginViaUi(page, bruno.email);
  await expect(page.getByTestId('balance')).toHaveText(/1\.150,75/);
  await expect(page.getByRole('list', { name: 'Extrato' })).toContainText('Pix recebido(a) de Ana');
});

test('transferência por número da conta', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  const carlos = await createCustomerViaApi(request, 'Carlos');

  await loginViaUi(page, ana.email);
  await page.goto('/transferir');
  await page.getByRole('tab', { name: 'Número da conta' }).click();
  await page.getByLabel('Número da conta').fill(carlos.accountNumber);
  await page.getByLabel('Valor (R$)').fill('1.000');
  await page.getByRole('button', { name: 'Transferir' }).click();
  await confirmPin(page);

  await expect(page.getByRole('status')).toContainText('1.000,00 enviados com sucesso');
});

test('saldo insuficiente mostra erro e não altera o saldo', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  const bruno = await createCustomerViaApi(request, 'Bruno');

  await loginViaUi(page, ana.email);
  await page.goto('/transferir');
  await page.getByLabel('Chave Pix (e-mail ou aleatória)').fill(bruno.email);
  await page.getByLabel('Valor (R$)').fill('1.000,01');
  await page.getByRole('button', { name: 'Transferir' }).click();
  await confirmPin(page);

  await expect(page.getByRole('alert')).toHaveText('Saldo insuficiente para esta operação.');
  await page.getByRole('link', { name: 'Início' }).click();
  await expect(page.getByTestId('balance')).toHaveText(/1\.000,00/);
});

test('valida valor e destino antes de enviar', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  await loginViaUi(page, ana.email);
  await page.goto('/transferir');

  await page.getByLabel('Chave Pix (e-mail ou aleatória)').fill('ninguem@e2e.dev');
  await page.getByLabel('Valor (R$)').fill('abc');
  await page.getByRole('button', { name: 'Transferir' }).click();
  await expect(page.getByRole('alert')).toHaveText('Informe um valor válido, por exemplo 150,00.');

  await page.getByLabel('Valor (R$)').fill('10,00');
  await page.getByRole('button', { name: 'Transferir' }).click();
  await confirmPin(page);
  await expect(page.getByRole('alert')).toHaveText('Conta de destino não encontrada.');
});
