import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    env: { NODE_ENV: 'test' },
    // Os testes de integração compartilham o banco de teste, então rodam um arquivo por vez
    fileParallelism: false,
    setupFiles: ['tests/setup.ts'],
    testTimeout: 15000,
  },
});
