import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { Errors } from '../../errors/AppError.js';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import * as accounts from '../accounts/accounts.repository.js';
import { toTransactionDto, type Transaction, type TransferService } from '../transfers/transfers.service.js';

const idParam = z.object({ id: z.uuid() });
const listSchema = z.object({
  status: z.enum(['completed', 'pending_review', 'rejected']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Endpoints do painel do gerente (Angular, etapa 4). */
export function managerRoutes(service: TransferService): Router {
  const router = Router();
  router.use(authenticate, requireRole('manager'));

  router.get('/customers', async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT u.id, u.name, u.email, a.id AS account_id, a.number, a.balance_cents, a.status
         FROM users u JOIN accounts a ON a.user_id = u.id
        WHERE u.role = 'customer' ORDER BY u.name`,
    );
    res.json(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        account: { id: r.account_id, number: r.number, balanceCents: r.balance_cents, status: r.status },
      })),
    );
  });

  router.get('/transactions', async (req, res) => {
    const { status, limit } = listSchema.parse(req.query);
    const { rows } = await pool.query<Transaction & Record<'from_name' | 'from_number' | 'to_name' | 'to_number', string>>(
      `SELECT t.id, t.from_account_id, t.to_account_id, t.amount_cents, t.type, t.status, t.risk_score,
              t.risk_reasons, t.description, t.created_at,
              fu.name AS from_name, fa.number AS from_number, tu.name AS to_name, ta.number AS to_number
         FROM transactions t
         JOIN accounts fa ON fa.id = t.from_account_id JOIN users fu ON fu.id = fa.user_id
         JOIN accounts ta ON ta.id = t.to_account_id JOIN users tu ON tu.id = ta.user_id
        WHERE ($1::text IS NULL OR t.status = $1)
        ORDER BY t.created_at DESC LIMIT $2`,
      [status ?? null, limit],
    );
    res.json(
      rows.map((r) => ({
        ...toTransactionDto(r),
        from: { name: r.from_name, accountNumber: r.from_number },
        to: { name: r.to_name, accountNumber: r.to_number },
      })),
    );
  });

  router.post('/transactions/:id/approve', async (req, res) => {
    const { id } = idParam.parse(req.params);
    res.json(toTransactionDto(await service.review(id, req.user!.id, 'approve')));
  });

  router.post('/transactions/:id/reject', async (req, res) => {
    const { id } = idParam.parse(req.params);
    res.json(toTransactionDto(await service.review(id, req.user!.id, 'reject')));
  });

  router.patch('/accounts/:id/status', async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { status } = z.object({ status: z.enum(['active', 'blocked']) }).parse(req.body);
    const account = await accounts.setStatus(pool, id, status);
    if (!account) throw Errors.notFound('Conta');
    res.json({ id: account.id, number: account.number, status: account.status });
  });

  return router;
}
