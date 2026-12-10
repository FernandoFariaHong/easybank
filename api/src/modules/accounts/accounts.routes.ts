import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { Errors } from '../../errors/AppError.js';
import { authenticate } from '../../middlewares/auth.js';
import * as accounts from './accounts.repository.js';

export const accountRoutes = Router();
accountRoutes.use(authenticate);

const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

accountRoutes.get('/me', async (req, res) => {
  const account = await accounts.findByUserId(pool, req.user!.id);
  if (!account) throw Errors.notFound('Conta');
  res.json({ id: account.id, number: account.number, balanceCents: account.balance_cents, status: account.status });
});

accountRoutes.get('/me/statement', async (req, res) => {
  const { limit, offset } = paginationSchema.parse(req.query);
  const account = await accounts.findByUserId(pool, req.user!.id);
  if (!account) throw Errors.notFound('Conta');
  const items = await accounts.getStatement(pool, account.id, limit, offset);
  res.json({
    items: items.map((t) => ({
      id: t.id,
      direction: t.direction,
      amountCents: t.amount_cents,
      type: t.type,
      status: t.status,
      description: t.description,
      counterpart: { name: t.counterpart_name, accountNumber: t.counterpart_account },
      createdAt: t.created_at,
    })),
    limit,
    offset,
  });
});
