import type { Request, RequestHandler } from 'express';
import { AppError } from '../errors/AppError.js';

export interface RateLimitOptions {
  /** Janela em milissegundos */
  windowMs: number;
  /** Máximo de requisições por janela e chave */
  max: number;
  /** O que identifica quem está pedindo (IP, usuário, IP + e-mail...) */
  key: (req: Request) => string;
}

/**
 * Limite de requisições em memória (janela fixa). Suficiente para uma instância;
 * com várias instâncias o contador iria para um Redis.
 */
export function rateLimit({ windowMs, max, key }: RateLimitOptions): RequestHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  let lastSweep = Date.now();

  return (req, res, next) => {
    const now = Date.now();
    if (now - lastSweep > windowMs) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      lastSweep = now;
    }
    const id = key(req);
    let entry = hits.get(id);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(id, entry);
    }
    entry.count += 1;
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    if (entry.count > max) {
      const retry = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retry));
      throw new AppError(429, 'TOO_MANY_REQUESTS', `Muitas tentativas. Tente de novo em ${retry} segundos.`);
    }
    next();
  };
}

/** Desliga o limite (usado nos testes que não testam o limite). */
export const noLimit: RequestHandler = (_req, _res, next) => next();
