import { env } from '../config/env.js';
import { pool } from './pool.js';

/** Apaga todos os dados (mantém as tabelas). Só para desenvolvimento: depois rode o seed. */
async function reset() {
  if (env.NODE_ENV === 'production') throw new Error('reset bloqueado em produção');
  await pool.query(
    'TRUNCATE users, accounts, transactions, ledger_journals, ledger_lines, audit_log, outbox_emails RESTART IDENTITY CASCADE',
  );
  console.log('Dados apagados. Rode "npm run seed" para recriar os usuários de demonstração.');
}

reset()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
