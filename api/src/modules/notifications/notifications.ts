import { Router } from 'express';
import { z } from 'zod';
import type { DbClient } from '../../db/pool.js';
import { pool } from '../../db/pool.js';
import { authenticate } from '../../middlewares/auth.js';

export interface NotificationInput {
  userId: string;
  kind: 'pix_received' | 'transfer_review' | 'transfer_approved' | 'transfer_rejected' | 'security' | 'card' | 'schedule';
  title: string;
  body: string;
  link?: string;
}

export async function notify(n: NotificationInput, db: DbClient = pool): Promise<void> {
  await db.query('INSERT INTO notifications (user_id, kind, title, body, link) VALUES ($1, $2, $3, $4, $5)', [
    n.userId,
    n.kind,
    n.title.slice(0, 80),
    n.body.slice(0, 200),
    n.link ?? null,
  ]);
}

/** Usuário dono de uma conta (para notificar quem recebe). */
export async function userOfAccount(db: DbClient, accountId: string): Promise<string | undefined> {
  const { rows } = await db.query<{ user_id: string }>('SELECT user_id FROM accounts WHERE id = $1', [accountId]);
  return rows[0]?.user_id;
}

export function notificationRoutes(): Router {
  const router = Router();
  router.use(authenticate);

  router.get('/', async (req, res) => {
    const { rows } = await pool.query(
      `SELECT id, kind, title, body, link, read_at, created_at FROM notifications
        WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
      [req.user!.id],
    );
    res.json({
      unread: rows.filter((r) => !r.read_at).length,
      items: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        title: r.title,
        body: r.body,
        link: r.link,
        read: Boolean(r.read_at),
        createdAt: r.created_at,
      })),
    });
  });

  router.post('/read', async (req, res) => {
    const { ids } = z.object({ ids: z.array(z.uuid()).max(100).optional() }).parse(req.body ?? {});
    await pool.query(
      `UPDATE notifications SET read_at = now()
        WHERE user_id = $1 AND read_at IS NULL AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))`,
      [req.user!.id, ids ?? null],
    );
    res.status(204).end();
  });

  return router;
}
