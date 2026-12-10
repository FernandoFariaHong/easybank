import type { DbClient } from '../../db/pool.js';
import { pool } from '../../db/pool.js';
import { currentContext } from '../../lib/context.js';
import { logger } from '../../lib/logger.js';

export type AuditAction =
  | 'auth.register'
  | 'auth.login'
  | 'auth.login_failed'
  | 'auth.locked'
  | 'auth.password_changed'
  | 'auth.password_reset_requested'
  | 'auth.password_reset'
  | 'auth.pin_set'
  | 'auth.pin_failed'
  | 'profile.updated'
  | 'pix.sent'
  | 'pix.key_created'
  | 'pix.key_deleted'
  | 'pix.limits_changed'
  | 'transfer.sent'
  | 'transfer.approved'
  | 'transfer.rejected'
  | 'boleto.paid'
  | 'recharge.paid'
  | 'card.invoice_paid'
  | 'card.invoice_installments'
  | 'card.blocked'
  | 'card.unblocked'
  | 'card.limit_changed'
  | 'card.virtual_created'
  | 'schedule.created'
  | 'schedule.canceled'
  | 'schedule.executed'
  | 'account.status_changed';

export interface AuditInput {
  action: AuditAction;
  actorId?: string | null;
  actorRole?: string | null;
  targetType?: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
}

/** Grava um evento de auditoria. Dentro de uma transação, use o mesmo `db` para gravar junto. */
export async function audit(input: AuditInput, db: DbClient = pool): Promise<void> {
  const ctx = currentContext();
  await db.query(
    `INSERT INTO audit_log (actor_id, actor_role, action, target_type, target_id, metadata, ip, request_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      input.actorId ?? ctx?.userId ?? null,
      input.actorRole ?? ctx?.role ?? null,
      input.action,
      input.targetType ?? null,
      input.targetId ?? null,
      input.metadata ?? {},
      ctx?.ip ?? null,
      ctx?.requestId ?? null,
    ],
  );
  logger.info('audit', { action: input.action, targetId: input.targetId });
}
