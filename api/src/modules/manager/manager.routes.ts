import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { Errors } from '../../errors/AppError.js';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import * as accounts from '../accounts/accounts.repository.js';
import { audit } from '../audit/audit.js';
import { reconcile } from '../ledger/ledger.js';
import { notify } from '../notifications/notifications.js';
import type { Scheduler } from '../scheduled/scheduled.js';
import { toTransactionDto, type Transaction, type TransferService } from '../transfers/transfers.service.js';

const idParam = z.object({ id: z.uuid() });
const listSchema = z.object({
  status: z.enum(['completed', 'pending_review', 'rejected']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Endpoints do painel do gerente (Angular, etapa 4). */
export function managerRoutes(service: TransferService, scheduler: Scheduler): Router {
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
    await audit({ action: 'account.status_changed', actorId: req.user!.id, actorRole: 'manager', targetType: 'account', targetId: id, metadata: { status } });
    await notify({
      userId: account.user_id,
      kind: 'security',
      title: status === 'blocked' ? 'Conta bloqueada' : 'Conta desbloqueada',
      body: status === 'blocked' ? 'Sua conta foi bloqueada pela equipe de segurança. Fale com seu gerente.' : 'Sua conta voltou a movimentar normalmente.',
    });
    res.json({ id: account.id, number: account.number, status: account.status });
  });

  /** Números do banco para o topo do painel. */
  router.get('/overview', async (_req, res) => {
    const { rows } = await pool.query(
      `SELECT
         (SELECT COUNT(*)::int FROM users WHERE role = 'customer') AS customers,
         (SELECT COUNT(*)::int FROM accounts WHERE status = 'blocked') AS blocked_accounts,
         (SELECT COALESCE(SUM(balance_cents), 0)::bigint FROM accounts) AS deposits_cents,
         (SELECT COALESCE(SUM(balance_cents), 0)::bigint FROM savings_boxes) AS savings_cents,
         (SELECT COUNT(*)::int FROM transactions WHERE status = 'pending_review') AS pending_reviews,
         (SELECT COALESCE(SUM(amount_cents), 0)::bigint FROM transactions WHERE status = 'pending_review') AS pending_cents,
         (SELECT COUNT(*)::int FROM transactions WHERE created_at > now() - interval '24 hours') AS transfers_24h,
         (SELECT COUNT(*)::int FROM bill_payments WHERE created_at > now() - interval '24 hours') AS bills_24h,
         (SELECT COALESCE(SUM(p.amount_cents), 0) - COALESCE((SELECT SUM(amount_cents) FROM card_payments), 0)
            FROM card_purchases p)::bigint AS card_outstanding_cents,
         (SELECT COUNT(*)::int FROM scheduled_payments WHERE status = 'scheduled') AS scheduled`,
    );
    const r = rows[0];
    res.json({
      customers: r.customers,
      blockedAccounts: r.blocked_accounts,
      depositsCents: r.deposits_cents,
      savingsCents: r.savings_cents,
      pendingReviews: r.pending_reviews,
      pendingCents: r.pending_cents,
      transfers24h: r.transfers_24h,
      bills24h: r.bills_24h,
      cardOutstandingCents: r.card_outstanding_cents,
      scheduled: r.scheduled,
    });
  });

  /** Ficha do cliente: conta, cartão, caixinhas e últimos pagamentos. */
  router.get('/customers/:id', async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { rows } = await pool.query(
      `SELECT u.id, u.name, u.email, u.created_at, u.locked_until, (u.transaction_pin_hash IS NOT NULL) AS has_pin,
              a.id AS account_id, a.number, a.balance_cents, a.status, a.pix_day_limit_cents, a.pix_night_limit_cents,
              c.last4, c.limit_cents, c.blocked AS card_blocked,
              (SELECT COALESCE(SUM(balance_cents), 0)::bigint FROM savings_boxes WHERE account_id = a.id) AS savings_cents,
              (SELECT COALESCE(SUM(amount_cents), 0)::bigint FROM card_purchases WHERE card_id = c.id)
                - (SELECT COALESCE(SUM(amount_cents), 0)::bigint FROM card_payments WHERE card_id = c.id) AS card_used_cents
         FROM users u JOIN accounts a ON a.user_id = u.id LEFT JOIN credit_cards c ON c.account_id = a.id
        WHERE u.id = $1 AND u.role = 'customer'`,
      [id],
    );
    const r = rows[0];
    if (!r) throw Errors.notFound('Cliente');
    const { rows: bills } = await pool.query(
      `SELECT id, kind, amount_cents, description, created_at FROM bill_payments WHERE account_id = $1 ORDER BY created_at DESC LIMIT 10`,
      [r.account_id],
    );
    const { rows: events } = await pool.query(
      `SELECT action, metadata, ip, created_at FROM audit_log WHERE actor_id = $1 ORDER BY created_at DESC LIMIT 15`,
      [id],
    );
    res.json({
      id: r.id,
      name: r.name,
      email: r.email,
      customerSince: r.created_at,
      loginLocked: Boolean(r.locked_until && new Date(r.locked_until) > new Date()),
      hasTransactionPin: r.has_pin,
      account: {
        id: r.account_id,
        number: r.number,
        balanceCents: r.balance_cents,
        status: r.status,
        pixLimits: { dayCents: r.pix_day_limit_cents, nightCents: r.pix_night_limit_cents },
      },
      savingsCents: r.savings_cents,
      card: r.last4 ? { last4: r.last4, limitCents: r.limit_cents, usedCents: r.card_used_cents ?? 0, blocked: r.card_blocked } : null,
      bills: bills.map((b) => ({ id: b.id, kind: b.kind, amountCents: b.amount_cents, description: b.description, createdAt: b.created_at })),
      events: events.map((e) => ({ action: e.action, metadata: e.metadata, ip: e.ip, createdAt: e.created_at })),
    });
  });

  /** Trilha de auditoria (somente leitura). */
  router.get('/audit', async (req, res) => {
    const { action, limit } = z
      .object({ action: z.string().max(40).optional(), limit: z.coerce.number().int().min(1).max(200).default(100) })
      .parse(req.query);
    const { rows } = await pool.query(
      `SELECT l.id, l.actor_id, u.name AS actor_name, l.actor_role, l.action, l.target_type, l.target_id,
              l.metadata, l.ip, l.request_id, l.created_at
         FROM audit_log l LEFT JOIN users u ON u.id = l.actor_id
        WHERE ($1::text IS NULL OR l.action LIKE $1 || '%')
        ORDER BY l.created_at DESC, l.id DESC LIMIT $2`,
      [action ?? null, limit],
    );
    res.json(
      rows.map((r) => ({
        id: String(r.id),
        actor: r.actor_id ? { id: r.actor_id, name: r.actor_name, role: r.actor_role } : null,
        action: r.action,
        target: r.target_type ? { type: r.target_type, id: r.target_id } : null,
        metadata: r.metadata,
        ip: r.ip,
        requestId: r.request_id,
        createdAt: r.created_at,
      })),
    );
  });

  /** Confere se cada saldo bate com o livro-razão e se tudo soma zero. */
  router.get('/ledger/check', async (_req, res) => {
    res.json(await reconcile(pool));
  });

  /** Roda agora os pagamentos agendados vencidos (o servidor também roda a cada minuto). */
  router.post('/scheduled/run', async (_req, res) => {
    res.json(await scheduler.runDue());
  });

  return router;
}
