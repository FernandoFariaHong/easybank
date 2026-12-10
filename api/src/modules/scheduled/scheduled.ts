import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool.js';
import { AppError, Errors } from '../../errors/AppError.js';
import { logger } from '../../lib/logger.js';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import * as accounts from '../accounts/accounts.repository.js';
import { audit } from '../audit/audit.js';
import { requirePin } from '../auth/pin.js';
import { notify } from '../notifications/notifications.js';
import type { PaymentsService } from '../payments/payments.service.js';
import { todayInSaoPaulo } from '../savings/savings.rules.js';
import type { TransferService } from '../transfers/transfers.service.js';

interface Scheduled {
  id: string;
  account_id: string;
  kind: 'pix' | 'transfer' | 'boleto';
  target: string;
  target_name: string | null;
  amount_cents: number;
  description: string | null;
  run_on: string;
  monthly: boolean;
  status: 'scheduled' | 'done' | 'failed' | 'canceled';
  last_error: string | null;
  executed_at: string | null;
  created_at: string;
}

const COLUMNS =
  'id, account_id, kind, target, target_name, amount_cents, description, run_on, monthly, status, last_error, executed_at, created_at';

export const ScheduleErrors = {
  invalidDate: () => new AppError(422, 'INVALID_SCHEDULE_DATE', 'Escolha uma data entre amanhã e daqui a 1 ano'),
  afterDue: () => new AppError(422, 'SCHEDULE_AFTER_DUE', 'A data passa do vencimento do boleto'),
  tooMany: () => new AppError(422, 'TOO_MANY_SCHEDULES', 'Limite de 20 agendamentos ativos'),
};

function toDto(s: Scheduled) {
  return {
    id: s.id,
    kind: s.kind,
    target: s.kind === 'boleto' ? `${s.target.slice(0, 5)}…${s.target.slice(-6)}` : s.target,
    targetName: s.target_name,
    amountCents: s.amount_cents,
    description: s.description,
    runOn: s.run_on,
    monthly: s.monthly,
    status: s.status,
    lastError: s.last_error,
    executedAt: s.executed_at,
  };
}

function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Mesmo dia no mês seguinte (31/jan → 28/fev). */
function nextMonth(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}

const createSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('pix'),
    pixKey: z.string().trim().toLowerCase().pipe(z.union([z.email(), z.uuid()])),
    amountCents: z.number().int().positive().max(100_000_000),
    description: z.string().trim().max(140).optional(),
    runOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    monthly: z.boolean().default(false),
  }),
  z.object({
    kind: z.literal('transfer'),
    toAccountNumber: z.string().regex(/^\d{6,12}$/),
    amountCents: z.number().int().positive().max(100_000_000),
    description: z.string().trim().max(140).optional(),
    runOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    monthly: z.boolean().default(false),
  }),
  z.object({
    kind: z.literal('boleto'),
    code: z.string().trim().min(1).max(80),
    description: z.string().trim().max(60).optional(),
    runOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
]);

export function createScheduler(transfers: TransferService, payments: PaymentsService, today: () => string = () => todayInSaoPaulo()) {
  async function create(userId: string, input: z.infer<typeof createSchema>) {
    const account = await accounts.findByUserId(pool, userId);
    if (!account) throw Errors.notFound('Conta');
    const day = today();
    if (input.runOn <= day || input.runOn > addDays(day, 366)) throw ScheduleErrors.invalidDate();

    const { rows: active } = await pool.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM scheduled_payments WHERE account_id = $1 AND status = 'scheduled'`,
      [account.id],
    );
    if (active[0].n >= 20) throw ScheduleErrors.tooMany();

    let target: string;
    let targetName: string | null = null;
    let amountCents: number;
    let monthly = false;
    if (input.kind === 'boleto') {
      const boleto = payments.previewBoleto(input.code);
      if (boleto.dueDate && input.runOn > boleto.dueDate) throw ScheduleErrors.afterDue();
      target = input.code.replace(/\D/g, '');
      targetName = input.description || `Boleto banco ${boleto.bankCode}`;
      amountCents = boleto.amountCents;
    } else {
      const to =
        input.kind === 'pix'
          ? await accounts.findByPixKey(pool, input.pixKey)
          : await accounts.findByNumber(pool, input.toAccountNumber);
      if (!to) throw Errors.notFound('Conta de destino');
      if (to.id === account.id) throw Errors.sameAccount();
      const { rows } = await pool.query<{ name: string }>('SELECT name FROM users WHERE id = $1', [to.user_id]);
      target = input.kind === 'pix' ? input.pixKey : input.toAccountNumber;
      targetName = rows[0].name;
      amountCents = input.amountCents;
      monthly = input.monthly;
    }
    const { rows } = await pool.query<Scheduled>(
      `INSERT INTO scheduled_payments (account_id, kind, target, target_name, amount_cents, description, run_on, monthly)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLUMNS}`,
      [account.id, input.kind, target, targetName, amountCents, input.description ?? null, input.runOn, monthly],
    );
    await audit({ action: 'schedule.created', actorId: userId, targetType: 'schedule', targetId: rows[0].id, metadata: { kind: input.kind, amountCents, runOn: input.runOn, monthly } });
    return toDto(rows[0]);
  }

  async function list(userId: string) {
    const { rows } = await pool.query<Scheduled>(
      `SELECT ${COLUMNS.split(', ').map((c) => `s.${c}`).join(', ')} FROM scheduled_payments s
         JOIN accounts a ON a.id = s.account_id
        WHERE a.user_id = $1 AND (s.status = 'scheduled' OR s.created_at > now() - interval '60 days')
        ORDER BY (s.status = 'scheduled') DESC, s.run_on, s.created_at`,
      [userId],
    );
    return rows.map(toDto);
  }

  async function cancel(userId: string, id: string) {
    const { rowCount } = await pool.query(
      `UPDATE scheduled_payments s SET status = 'canceled' FROM accounts a
        WHERE s.id = $1 AND a.id = s.account_id AND a.user_id = $2 AND s.status = 'scheduled'`,
      [id, userId],
    );
    if (!rowCount) throw Errors.notFound('Agendamento');
    await audit({ action: 'schedule.canceled', actorId: userId, targetType: 'schedule', targetId: id });
  }

  /**
   * Executa os agendamentos do dia. Cada execução usa uma chave de idempotência
   * (id + data), então rodar duas vezes nunca paga duas vezes.
   */
  async function runDue(): Promise<{ executed: number; failed: number }> {
    const day = today();
    const { rows } = await pool.query<Scheduled & { user_id: string }>(
      `SELECT ${COLUMNS.split(', ').map((c) => `s.${c}`).join(', ')}, a.user_id FROM scheduled_payments s
         JOIN accounts a ON a.id = s.account_id
        WHERE s.status = 'scheduled' AND s.run_on <= $1 ORDER BY s.run_on, s.created_at LIMIT 200`,
      [day],
    );
    let executed = 0;
    let failed = 0;
    for (const s of rows) {
      try {
        if (s.kind === 'boleto') {
          await payments.payBoleto(s.user_id, s.target, s.target_name ?? undefined);
        } else {
          await transfers.transfer({
            userId: s.user_id,
            amountCents: s.amount_cents,
            ...(s.kind === 'pix' ? { pixKey: s.target } : { toAccountNumber: s.target }),
            description: s.description ?? 'Agendado',
            idempotencyKey: `schedule-${s.id}-${s.run_on}`,
          });
        }
        await pool.query(
          `UPDATE scheduled_payments SET executed_at = now(), last_error = NULL,
                  status = CASE WHEN monthly THEN 'scheduled' ELSE 'done' END,
                  run_on = CASE WHEN monthly THEN $2::date ELSE run_on END
            WHERE id = $1`,
          [s.id, nextMonth(s.run_on)],
        );
        await audit({ action: 'schedule.executed', actorId: s.user_id, targetType: 'schedule', targetId: s.id, metadata: { amountCents: s.amount_cents } });
        executed += 1;
      } catch (error) {
        const message = error instanceof AppError ? error.message : 'Erro inesperado';
        await pool.query(`UPDATE scheduled_payments SET status = 'failed', last_error = $2 WHERE id = $1`, [s.id, message.slice(0, 140)]);
        await notify({
          userId: s.user_id,
          kind: 'schedule',
          title: 'Pagamento agendado não realizado',
          body: `${s.target_name ?? 'Agendamento'}: ${message}`,
          link: '/agendamentos',
        });
        if (!(error instanceof AppError)) logger.error('schedule_failed', { scheduleId: s.id, error: String(error) });
        failed += 1;
      }
    }
    return { executed, failed };
  }

  return { create, list, cancel, runDue };
}

export type Scheduler = ReturnType<typeof createScheduler>;

export function scheduledRoutes(scheduler: Scheduler): Router {
  const router = Router();
  router.use(authenticate, requireRole('customer'));

  router.get('/', async (req, res) => {
    res.json(await scheduler.list(req.user!.id));
  });

  router.post('/', requirePin, async (req, res) => {
    res.status(201).json(await scheduler.create(req.user!.id, createSchema.parse(req.body)));
  });

  router.delete('/:id', async (req, res) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    await scheduler.cancel(req.user!.id, id);
    res.status(204).end();
  });

  return router;
}
