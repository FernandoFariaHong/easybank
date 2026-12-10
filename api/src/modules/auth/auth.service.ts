import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError, Errors } from '../../errors/AppError.js';
import { signToken, type Role } from '../../middlewares/auth.js';
import { audit } from '../audit/audit.js';
import * as ledger from '../ledger/ledger.js';
import { notify } from '../notifications/notifications.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';
import { isWeakPin, PinErrors } from './pin.js';

/** Crédito de boas-vindas simulado (R$ 1.000,00), para o app de demonstração ter saldo. */
export const WELCOME_BALANCE_CENTS = 100_000;
const BCRYPT_ROUNDS = 10;
export const MAX_LOGIN_FAILURES = 5;
export const LOGIN_LOCK_MINUTES = 15;
const RESET_CODE_MINUTES = 15;
const MAX_RESET_ATTEMPTS = 5;

// Hash fixo usado quando o e-mail não existe, para o login levar o mesmo tempo
// nos dois casos e não revelar quais e-mails estão cadastrados.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-1', BCRYPT_ROUNDS);

export const AuthErrors = {
  locked: (minutes: number) =>
    new AppError(423, 'LOGIN_LOCKED', `Acesso bloqueado por segurança depois de ${MAX_LOGIN_FAILURES} senhas erradas. Tente em ${minutes} min ou redefina a senha.`),
  invalidResetCode: () => new AppError(422, 'INVALID_RESET_CODE', 'Código inválido ou expirado. Peça um novo.'),
  wrongPassword: () => new AppError(422, 'WRONG_PASSWORD', 'Senha atual incorreta'),
};

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  hasTransactionPin: boolean;
}

interface UserRow {
  id: string;
  name: string;
  email: string;
  role: Role;
  password_hash: string;
  token_version: number;
  failed_logins: number;
  locked_until: Date | null;
  transaction_pin_hash: string | null;
}

function toPublic(u: UserRow): PublicUser {
  return { id: u.id, name: u.name, email: u.email, role: u.role, hasTransactionPin: Boolean(u.transaction_pin_hash) };
}

function session(u: UserRow) {
  return { user: toPublic(u), token: signToken({ id: u.id, role: u.role, tokenVersion: u.token_version }) };
}

async function findUser(where: 'id' | 'email', value: string): Promise<UserRow | undefined> {
  const { rows } = await pool.query<UserRow>(
    `SELECT id, name, email, role, password_hash, token_version, failed_logins, locked_until, transaction_pin_hash
       FROM users WHERE ${where} = $1`,
    [value],
  );
  return rows[0];
}

export async function register(input: RegisterInput) {
  if (input.transactionPin && isWeakPin(input.transactionPin)) throw PinErrors.weak();
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const pinHash = input.transactionPin ? await bcrypt.hash(input.transactionPin, BCRYPT_ROUNDS) : null;
  const user = await withTransaction(async (client) => {
    const existing = await client.query('SELECT 1 FROM users WHERE email = $1', [input.email]);
    if (existing.rowCount) throw Errors.emailInUse();

    const { rows } = await client.query<UserRow>(
      `INSERT INTO users (name, email, password_hash, transaction_pin_hash) VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, role, password_hash, token_version, failed_logins, locked_until, transaction_pin_hash`,
      [input.name, input.email, passwordHash, pinHash],
    );
    const { rows: acc } = await client.query<{ id: string }>('INSERT INTO accounts (user_id) VALUES ($1) RETURNING id', [rows[0].id]);
    await ledger.creditFrom(client, acc[0].id, 'welcome_bonus', WELCOME_BALANCE_CENTS, 'welcome_bonus', acc[0].id, 'Crédito de boas-vindas');
    await audit({ action: 'auth.register', actorId: rows[0].id, actorRole: 'customer', targetType: 'account', targetId: acc[0].id }, client);
    return rows[0];
  }).catch((error: { code?: string }) => {
    // Corrida entre dois cadastros com o mesmo e-mail: o UNIQUE do banco decide
    if (error.code === '23505') throw Errors.emailInUse();
    throw error;
  });
  return session(user);
}

export async function login(input: LoginInput) {
  const found = await findUser('email', input.email);
  if (found?.locked_until && found.locked_until > new Date()) {
    await audit({ action: 'auth.login_failed', actorId: found.id, metadata: { reason: 'locked' } });
    throw AuthErrors.locked(Math.ceil((found.locked_until.getTime() - Date.now()) / 60_000));
  }
  const ok = await bcrypt.compare(input.password, found?.password_hash ?? DUMMY_HASH);
  if (!found || !ok) {
    if (found) {
      const failures = found.failed_logins + 1;
      const lock = failures >= MAX_LOGIN_FAILURES;
      await pool.query(
        `UPDATE users SET failed_logins = $2,
                locked_until = CASE WHEN $3 THEN now() + make_interval(mins => $4) ELSE NULL END
          WHERE id = $1`,
        [found.id, lock ? 0 : failures, lock, LOGIN_LOCK_MINUTES],
      );
      await audit({ action: lock ? 'auth.locked' : 'auth.login_failed', actorId: found.id, metadata: { failures } });
      if (lock) {
        await notify({
          userId: found.id,
          kind: 'security',
          title: 'Acesso bloqueado',
          body: `Bloqueamos o acesso por ${LOGIN_LOCK_MINUTES} minutos depois de ${MAX_LOGIN_FAILURES} senhas erradas.`,
        });
        throw AuthErrors.locked(LOGIN_LOCK_MINUTES);
      }
    }
    throw Errors.invalidCredentials();
  }
  if (found.failed_logins > 0 || found.locked_until) {
    await pool.query('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [found.id]);
  }
  await audit({ action: 'auth.login', actorId: found.id, actorRole: found.role });
  return session(found);
}

/** Token novo com a validade renovada (o app chama enquanto o cliente está usando). */
export async function refresh(userId: string) {
  const user = await findUser('id', userId);
  if (!user) throw Errors.unauthorized();
  return session(user);
}

export async function profile(userId: string) {
  const { rows } = await pool.query<{
    id: string;
    name: string;
    email: string;
    role: Role;
    transaction_pin_hash: string | null;
    created_at: string;
    number: string | null;
    pix_day_limit_cents: number | null;
    pix_night_limit_cents: number | null;
  }>(
    `SELECT u.id, u.name, u.email, u.role, u.transaction_pin_hash, u.created_at, a.number,
            a.pix_day_limit_cents, a.pix_night_limit_cents
       FROM users u LEFT JOIN accounts a ON a.user_id = u.id WHERE u.id = $1`,
    [userId],
  );
  const u = rows[0];
  if (!u) throw Errors.notFound('Usuário');
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    hasTransactionPin: Boolean(u.transaction_pin_hash),
    customerSince: u.created_at,
    account: u.number ? { branch: '0001', number: u.number, bankCode: '999', bankName: 'EasyBank (fictício)' } : null,
    pixLimits: u.number ? { dayCents: u.pix_day_limit_cents, nightCents: u.pix_night_limit_cents } : null,
  };
}

export async function updateProfile(userId: string, name: string) {
  await pool.query('UPDATE users SET name = $2 WHERE id = $1', [userId, name]);
  await audit({ action: 'profile.updated', actorId: userId, metadata: { fields: ['name'] } });
  return profile(userId);
}

async function assertPassword(userId: string, password: string) {
  const user = await findUser('id', userId);
  if (!user || !(await bcrypt.compare(password, user.password_hash))) throw AuthErrors.wrongPassword();
  return user;
}

/** Troca a senha e derruba as outras sessões (token_version + 1). */
export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  await assertPassword(userId, currentPassword);
  const hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await pool.query('UPDATE users SET password_hash = $2, token_version = token_version + 1 WHERE id = $1', [userId, hash]);
  await audit({ action: 'auth.password_changed', actorId: userId });
  await notify({ userId, kind: 'security', title: 'Senha alterada', body: 'Sua senha de acesso foi alterada. Se não foi você, redefina agora.' });
  return session((await findUser('id', userId))!);
}

export async function setPin(userId: string, password: string, pin: string) {
  if (isWeakPin(pin)) throw PinErrors.weak();
  await assertPassword(userId, password);
  const hash = await bcrypt.hash(pin, BCRYPT_ROUNDS);
  await pool.query('UPDATE users SET transaction_pin_hash = $2, pin_failures = 0, pin_locked_until = NULL WHERE id = $1', [userId, hash]);
  await audit({ action: 'auth.pin_set', actorId: userId });
  await notify({ userId, kind: 'security', title: 'Senha de transação definida', body: 'Ela será pedida em Pix, boletos, recargas e faturas.' });
}

/**
 * Esqueci a senha: gera um código de 6 números válido por 15 minutos e "envia" por e-mail
 * (caixa de entrada simulada). A resposta é sempre a mesma, exista o e-mail ou não.
 */
export async function forgotPassword(email: string) {
  const user = await findUser('email', email);
  if (!user) return;
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const hash = await bcrypt.hash(code, BCRYPT_ROUNDS);
  await withTransaction(async (db) => {
    // Só o código mais novo vale
    await db.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [user.id]);
    await db.query(
      `INSERT INTO password_resets (user_id, code_hash, expires_at) VALUES ($1, $2, now() + make_interval(mins => $3))`,
      [user.id, hash, RESET_CODE_MINUTES],
    );
    await db.query('INSERT INTO outbox_emails (to_email, subject, body) VALUES ($1, $2, $3)', [
      user.email,
      'Código para redefinir sua senha',
      `Olá, ${user.name.split(' ')[0]}. Seu código é ${code}. Ele vale por ${RESET_CODE_MINUTES} minutos. Se não foi você, ignore este e-mail.`,
    ]);
    await audit({ action: 'auth.password_reset_requested', actorId: user.id }, db);
  });
}

export async function resetPassword(email: string, code: string, newPassword: string) {
  const user = await findUser('email', email);
  if (!user) throw AuthErrors.invalidResetCode();
  const { rows } = await pool.query<{ id: string; code_hash: string; attempts: number }>(
    `SELECT id, code_hash, attempts FROM password_resets
      WHERE user_id = $1 AND used_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1`,
    [user.id],
  );
  const reset = rows[0];
  if (!reset || reset.attempts >= MAX_RESET_ATTEMPTS) throw AuthErrors.invalidResetCode();
  if (!(await bcrypt.compare(code, reset.code_hash))) {
    await pool.query('UPDATE password_resets SET attempts = attempts + 1 WHERE id = $1', [reset.id]);
    throw AuthErrors.invalidResetCode();
  }
  const hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await withTransaction(async (db) => {
    await db.query('UPDATE password_resets SET used_at = now() WHERE id = $1', [reset.id]);
    await db.query(
      `UPDATE users SET password_hash = $2, token_version = token_version + 1, failed_logins = 0, locked_until = NULL
        WHERE id = $1`,
      [user.id, hash],
    );
    await audit({ action: 'auth.password_reset', actorId: user.id }, db);
    await notify({ userId: user.id, kind: 'security', title: 'Senha redefinida', body: 'Sua senha foi redefinida pelo código enviado ao seu e-mail.' }, db);
  });
}

/** Caixa de entrada simulada: últimos e-mails enviados a um endereço (só em modo demonstração). */
export async function mailbox(email: string) {
  const { rows } = await pool.query(
    'SELECT id, subject, body, created_at FROM outbox_emails WHERE to_email = $1 ORDER BY created_at DESC LIMIT 10',
    [email],
  );
  return rows.map((r) => ({ id: r.id, subject: r.subject, body: r.body, createdAt: r.created_at }));
}
