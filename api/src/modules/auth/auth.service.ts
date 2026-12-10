import bcrypt from 'bcryptjs';
import { pool, withTransaction } from '../../db/pool.js';
import { Errors } from '../../errors/AppError.js';
import { signToken, type Role } from '../../middlewares/auth.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';

/** Crédito de boas-vindas simulado (R$ 1.000,00), para o app de demonstração ter saldo. */
export const WELCOME_BALANCE_CENTS = 100_000;
const BCRYPT_ROUNDS = 10;

// Hash fixo usado quando o e-mail não existe, para o login levar o mesmo tempo
// nos dois casos e não revelar quais e-mails estão cadastrados.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-1', BCRYPT_ROUNDS);

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export async function register(input: RegisterInput): Promise<{ user: PublicUser; token: string }> {
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const user = await withTransaction(async (client) => {
    const existing = await client.query('SELECT 1 FROM users WHERE email = $1', [input.email]);
    if (existing.rowCount) throw Errors.emailInUse();

    const { rows } = await client.query<PublicUser>(
      `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
       RETURNING id, name, email, role`,
      [input.name, input.email, passwordHash],
    );
    await client.query('INSERT INTO accounts (user_id, balance_cents) VALUES ($1, $2)', [
      rows[0].id,
      WELCOME_BALANCE_CENTS,
    ]);
    return rows[0];
  }).catch((error: { code?: string }) => {
    // Corrida entre dois cadastros com o mesmo e-mail: o UNIQUE do banco decide
    if (error.code === '23505') throw Errors.emailInUse();
    throw error;
  });
  return { user, token: signToken(user) };
}

export async function login(input: LoginInput): Promise<{ user: PublicUser; token: string }> {
  const { rows } = await pool.query<PublicUser & { password_hash: string }>(
    'SELECT id, name, email, role, password_hash FROM users WHERE email = $1',
    [input.email],
  );
  const found = rows[0];
  const ok = await bcrypt.compare(input.password, found?.password_hash ?? DUMMY_HASH);
  if (!found || !ok) throw Errors.invalidCredentials();

  const user: PublicUser = { id: found.id, name: found.name, email: found.email, role: found.role };
  return { user, token: signToken(user) };
}
