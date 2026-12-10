import { defineConfig, devices } from '@playwright/test';

export const API_URL = 'http://localhost:3002';
const WEB_URL = 'http://localhost:4300';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: WEB_URL, locale: 'pt-BR', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // API real no banco de teste, com o seed (cria o gerente de demonstração).
      // RISK_REVIEW_THRESHOLD=0 faz toda transferência cair em análise, deixando o teste previsível.
      command: 'npm run migrate && npm run seed && npx tsx src/server.ts',
      cwd: '../api',
      url: `${API_URL}/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
      env: {
        NODE_ENV: 'test',
        PORT: '3002',
        DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://easybank:easybank@localhost:5433/easybank',
        TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://easybank:easybank@localhost:5433/easybank_test',
        JWT_SECRET: process.env.JWT_SECRET ?? 'segredo-de-teste-e2e-com-pelo-menos-32-caracteres',
        ANTIFRAUD_URL: '',
        RISK_REVIEW_THRESHOLD: '0',
      },
    },
    {
      command: 'npx ng serve --port 4300',
      url: WEB_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: { API_URL },
    },
  ],
});
