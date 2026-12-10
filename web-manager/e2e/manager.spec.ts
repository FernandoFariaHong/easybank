import { expect, test } from '@playwright/test';
import { balanceOf, createCustomer, loginAsManager, transfer, uniqueName } from './helpers';

test('cliente comum não entra no painel do gerente', async ({ page, request }) => {
  const customer = await createCustomer(request, uniqueName('Cliente'));
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(customer.email);
  await page.getByLabel('Senha').fill('Senha123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toHaveText('Acesso restrito a gerentes.');
});

test('painel exige login', async ({ page }) => {
  await page.goto('/clientes');
  await expect(page).toHaveURL(/\/login$/);
});

test('gerente aprova transação em análise e o valor chega ao destino', async ({ page, request }) => {
  const sender = await createCustomer(request, uniqueName('Ana'));
  const receiver = await createCustomer(request, uniqueName('Bruno'));
  await transfer(request, sender.token, receiver.accountNumber, 45_000);

  await loginAsManager(page);
  const row = page.getByRole('row').filter({ hasText: sender.name });
  await expect(row).toContainText(receiver.name);
  await expect(row).toContainText('450,00');

  await row.getByRole('button', { name: 'Aprovar' }).click();
  await expect(page.getByRole('status')).toContainText(`Transação de ${sender.name} aprovada`);
  await expect(page.getByRole('row').filter({ hasText: sender.name })).toHaveCount(0);

  expect(await balanceOf(request, receiver.token)).toBe(145_000);
  expect(await balanceOf(request, sender.token)).toBe(55_000);
});

test('gerente recusa transação e o valor volta para a origem', async ({ page, request }) => {
  const sender = await createCustomer(request, uniqueName('Carla'));
  const receiver = await createCustomer(request, uniqueName('Diego'));
  await transfer(request, sender.token, receiver.accountNumber, 30_000);
  expect(await balanceOf(request, sender.token)).toBe(70_000); // reservado

  await loginAsManager(page);
  await page.getByRole('row').filter({ hasText: sender.name }).getByRole('button', { name: 'Recusar' }).click();
  await expect(page.getByRole('status')).toContainText('o valor voltou para a conta de origem');

  expect(await balanceOf(request, sender.token)).toBe(100_000);
  expect(await balanceOf(request, receiver.token)).toBe(100_000);
});

test('gerente bloqueia e desbloqueia a conta de um cliente', async ({ page, request }) => {
  const customer = await createCustomer(request, uniqueName('Elisa'));
  const other = await createCustomer(request, uniqueName('Fabio'));

  await loginAsManager(page);
  await page.getByRole('link', { name: 'Clientes', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Buscar cliente' }).fill(customer.name);
  const row = page.getByRole('row').filter({ hasText: customer.name });
  await expect(row).toHaveCount(1);

  await row.getByRole('button', { name: 'Bloquear' }).click();
  await expect(row).toContainText('Bloqueada');

  // conta bloqueada não consegue transferir
  const blocked = await request.post('http://localhost:3002/transfers', {
    headers: { authorization: `Bearer ${customer.token}`, 'x-transaction-pin': '2580' },
    data: { toAccountNumber: other.accountNumber, amountCents: 100 },
  });
  expect(blocked.status()).toBe(422);

  await row.getByRole('button', { name: 'Desbloquear' }).click();
  await expect(row).toContainText('Ativa');
});
