import { expect, test } from '@playwright/test';
import { createCustomerViaApi, loginViaUi } from './helpers';

test('caixinha: cria com meta, guarda, resgata e o saldo da conta acompanha', async ({ page, request }) => {
  const ana = await createCustomerViaApi(request, 'Ana');
  await loginViaUi(page, ana.email);

  await page.getByRole('link', { name: 'Investimentos' }).click();
  // A taxa vem da API do Banco Central, que às vezes demora (há uma taxa de reserva se cair)
  await expect(page.getByText(/100% do CDI/)).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: '+ Nova caixinha' }).click();
  await page.getByLabel('Nome').fill('Viagem');
  await page.getByLabel('Meta (opcional, R$)').fill('1.000,00');
  await page.getByRole('button', { name: 'Criar caixinha' }).click();

  const box = page.getByRole('listitem').filter({ hasText: 'Viagem' });
  await box.getByRole('button', { name: 'Guardar' }).click();
  await box.getByLabel('Quanto guardar? (R$)').fill('250,00');
  await box.getByRole('button', { name: 'Guardar' }).click();

  await expect(page.getByTestId('total-saved')).toHaveText(/250,00/);
  await expect(box).toContainText('25% da meta');
  await expect(page.getByText(/Saldo disponível na conta: R\$\s750,00/)).toBeVisible();

  await box.getByRole('button', { name: 'Resgatar' }).click();
  await box.getByLabel('Quanto resgatar? (R$)').fill('300,00');
  await box.getByRole('button', { name: 'Resgatar' }).click();
  await expect(page.getByRole('alert')).toContainText('Saldo da caixinha insuficiente');

  await box.getByLabel('Quanto resgatar? (R$)').fill('250,00');
  await box.getByRole('button', { name: 'Resgatar' }).click();
  await expect(page.getByTestId('total-saved')).toHaveText(/0,00/);

  page.once('dialog', (dialog) => dialog.accept());
  await box.getByRole('button', { name: 'Apagar' }).click();
  await expect(page.getByText('Você ainda não tem caixinhas')).toBeVisible();
});
