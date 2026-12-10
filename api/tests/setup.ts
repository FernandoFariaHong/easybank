// Valores padrão para rodar os testes mesmo sem api/.env (ex.: no GitHub Actions)
process.env.DATABASE_URL ??= 'postgres://easybank:easybank@localhost:5433/easybank';
process.env.TEST_DATABASE_URL ??= 'postgres://easybank:easybank@localhost:5433/easybank_test';
process.env.JWT_SECRET ??= 'segredo-de-teste-com-pelo-menos-32-caracteres';
