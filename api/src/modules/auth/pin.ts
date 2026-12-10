import bcrypt from 'bcryptjs';
import type { RequestHandler } from 'express';
import { pool } from '../../db/pool.js';
import { AppError } from '../../errors/AppError.js';
import { audit } from '../audit/audit.js';

export const MAX_PIN_FAILURES = 3;
export const PIN_LOCK_MINUTES = 30;
export const pinSchemaRegex = /^\d{4}$/;

export const PinErrors = {
  notSet: () => new AppError(428, 'PIN_NOT_SET', 'Crie sua senha de transação para continuar'),
  required: () => new AppError(401, 'PIN_REQUIRED', 'Digite sua senha de transação de 4 números'),
  invalid: (left: number) =>
    new AppError(401, 'PIN_INVALID', `Senha de transação incorreta. ${left} tentativa(s) antes do bloqueio.`, { attemptsLeft: left }),
  locked: () =>
    new AppError(423, 'PIN_LOCKED', `Senha de transação bloqueada por ${PIN_LOCK_MINUTES} minutos depois de ${MAX_PIN_FAILURES} erros`),
  weak: () => new AppError(422, 'PIN_WEAK', 'Evite senhas fáceis como 1234, 0000 ou 1111'),
};

const WEAK_PINS = new Set(['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321', '0123', '9876']);
export function isWeakPin(pin: string): boolean {
  return WEAK_PINS.has(pin);
}

/** Confere a senha de transação (4 números) com bloqueio depois de 3 erros. */
export async function verifyPin(userId: string, pin: string | undefined): Promise<void> {
  const { rows } = await pool.query<{ transaction_pin_hash: string | null; pin_failures: number; pin_locked_until: Date | null }>(
    'SELECT transaction_pin_hash, pin_failures, pin_locked_until FROM users WHERE id = $1',
    [userId],
  );
  const user = rows[0];
  if (!user?.transaction_pin_hash) throw PinErrors.notSet();
  if (user.pin_locked_until && user.pin_locked_until > new Date()) throw PinErrors.locked();
  if (!pin || !pinSchemaRegex.test(pin)) throw PinErrors.required();

  if (await bcrypt.compare(pin, user.transaction_pin_hash)) {
    if (user.pin_failures > 0) await pool.query('UPDATE users SET pin_failures = 0, pin_locked_until = NULL WHERE id = $1', [userId]);
    return;
  }
  const failures = user.pin_failures + 1;
  const lock = failures >= MAX_PIN_FAILURES;
  await pool.query(
    `UPDATE users SET pin_failures = $2,
            pin_locked_until = CASE WHEN $3 THEN now() + make_interval(mins => $4) ELSE NULL END
      WHERE id = $1`,
    [userId, lock ? 0 : failures, lock, PIN_LOCK_MINUTES],
  );
  await audit({ action: 'auth.pin_failed', actorId: userId, metadata: { locked: lock } });
  throw lock ? PinErrors.locked() : PinErrors.invalid(MAX_PIN_FAILURES - failures);
}

/** Exige o cabeçalho X-Transaction-Pin nas operações que movem dinheiro. */
export const requirePin: RequestHandler = async (req, _res, next) => {
  await verifyPin(req.user!.id, req.header('X-Transaction-Pin') ?? undefined);
  next();
};
