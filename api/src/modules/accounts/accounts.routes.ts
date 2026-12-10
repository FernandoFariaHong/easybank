import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { Errors } from '../../errors/AppError.js';
import { authenticate } from '../../middlewares/auth.js';
import * as accounts from './accounts.repository.js';
import { getStatement, getStatementItem, STATEMENT_TYPES } from './statement.js';

export const accountRoutes = Router();
accountRoutes.use(authenticate);

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD');
const statementSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  from: date.optional(),
  to: date.optional(),
  direction: z.enum(['in', 'out']).optional(),
  // ?type=pix,boleto
  type: z
    .string()
    .transform((v) => v.split(',').filter(Boolean))
    .pipe(z.array(z.enum(STATEMENT_TYPES)))
    .optional(),
  q: z.string().trim().max(60).optional(),
});

async function myAccount(userId: string) {
  const account = await accounts.findByUserId(pool, userId);
  if (!account) throw Errors.notFound('Conta');
  return account;
}

accountRoutes.get('/me', async (req, res) => {
  const account = await myAccount(req.user!.id);
  res.json({ id: account.id, number: account.number, balanceCents: account.balance_cents, status: account.status });
});

accountRoutes.get('/me/statement', async (req, res) => {
  const { type, q, ...filters } = statementSchema.parse(req.query);
  const account = await myAccount(req.user!.id);
  const items = await getStatement(pool, account.id, { ...filters, types: type, q: q || undefined });
  res.json({ items, limit: filters.limit, offset: filters.offset });
});

accountRoutes.get('/me/statement/:id', async (req, res) => {
  const { id } = z.object({ id: z.string().regex(/^\d{1,18}$/) }).parse(req.params);
  const account = await myAccount(req.user!.id);
  const item = await getStatementItem(pool, account.id, id);
  if (!item) throw Errors.notFound('Lançamento');
  res.json(item);
});
