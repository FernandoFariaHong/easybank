import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { Errors } from '../errors/AppError.js';
import { currentContext } from '../lib/context.js';

export type Role = 'customer' | 'manager';
export interface AuthUser {
  id: string;
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser & { tokenVersion: number }): string {
  return jwt.sign({ role: user.role, ver: user.tokenVersion }, env.JWT_SECRET, {
    subject: user.id,
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

/**
 * Valida o token e confere a versão no banco: trocar a senha ou sair de todos
 * os aparelhos aumenta a versão e derruba os tokens antigos na hora.
 */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw Errors.unauthorized();
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(header.slice(7), env.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
  } catch {
    throw Errors.unauthorized('Token inválido ou expirado');
  }
  if (!payload.sub || (payload.role !== 'customer' && payload.role !== 'manager')) {
    throw Errors.unauthorized('Token inválido');
  }
  const { rows } = await pool.query<{ token_version: number }>('SELECT token_version FROM users WHERE id = $1', [payload.sub]);
  if (!rows[0] || rows[0].token_version !== (payload.ver ?? 0)) throw Errors.unauthorized('Sessão encerrada. Entre de novo.');

  req.user = { id: payload.sub, role: payload.role };
  const ctx = currentContext();
  if (ctx) {
    ctx.userId = payload.sub;
    ctx.role = payload.role;
  }
  next();
};

export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) throw Errors.forbidden();
    next();
  };
