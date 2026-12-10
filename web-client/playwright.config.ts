import { defineConfig, devices } from '@playwright/test';

// Portas próprias para os testes, para não brigar com o ambiente de desenvolvimento
export const API_URL = 'http://localhost:3001';
const WEB_URL = 'http://localhost:5174';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: WEB_URL,
    locale: 'pt-BR',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // API real, usando o banco de teste (NODE_ENV=test → TEST_DATABASE_URL)
      command: 'npm run migrate && npx tsx src/server.ts',
      cwd: '../api',
      url: `${API_URL}/health`,
      reuseExistingServer: !process.env.CI,
      env: {
        NODE_ENV: 'test',
        PORT: '3001',
        DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://easybank:easybank@localhost:5433/easybank',
        TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://easybank:easybank@localhost:5433/easybank_test',
        JWT_SECRET: process.env.JWT_SECRET ?? 'segredo-de-teste-e2e-com-pelo-menos-32-caracteres',
        ANTIFRAUD_URL: '',
      },
    },
    {
      // --bypass-lock: permite rodar os testes com o `npm run dev` aberto (as portas são outras)
      command: 'npx vite --bypass-lock',
      url: WEB_URL,
      reuseExistingServer: !process.env.CI,
      env: { PORT: '5174', API_URL },
    },
  ],
});
