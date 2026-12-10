import pg from 'pg';
import { env } from '../config/env.js';

// BIGINT (valores em centavos) chega como string; convertemos para number.
// Seguro até 2^53 centavos, muito acima de qualquer saldo realista.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (value) => Number(value));
// DATE fica como texto 'YYYY-MM-DD', sem conversão de fuso horário
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10 });

export type DbClient = pg.PoolClient | pg.Pool;

/** Executa `fn` dentro de uma transação; faz ROLLBACK se algo lançar erro. */
export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
