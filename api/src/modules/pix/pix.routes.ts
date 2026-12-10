import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db/pool.js';
import { AppError, Errors } from '../../errors/AppError.js';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import * as accounts from '../accounts/accounts.repository.js';
import { audit } from '../audit/audit.js';
import { verifyPin } from '../auth/pin.js';

const MAX_RANDOM_KEYS = 5;
const MAX_DAY = 5_000_000; // R$ 50.000
const MAX_NIGHT = 1_000_000; // R$ 10.000
const idSchema = z.object({ id: z.uuid() });

async function owner(userId: string) {
  const { rows } = await pool.query<{ name: string; email: string }>('SELECT name, email FROM users WHERE id = $1', [userId]);
  const account = await accounts.findByUserId(pool, userId);
  if (!rows[0] || !account) throw Errors.notFound('Conta');
  return { ...rows[0], account };
}

async function listKeys(userId: string) {
  const { name, email, account } = await owner(userId);
  const { rows } = await pool.query<{ id: string; key: string; created_at: string }>(
    'SELECT id, key, created_at FROM pix_keys WHERE account_id = $1 ORDER BY created_at, id',
    [account.id],
  );
  return {
    holderName: name,
    keys: [
      { id: null, kind: 'email', key: email },
      ...rows.map((k) => ({ id: k.id, kind: 'random', key: k.key, createdAt: k.created_at })),
    ],
  };
}

/** Minhas chaves Pix: e-mail (sempre ativa) e até 5 chaves aleatórias. */
export function pixRoutes(): Router {
  const router = Router();
  router.use(authenticate, requireRole('customer'));

  router.get('/keys', async (req, res) => {
    res.json(await listKeys(req.user!.id));
  });

  router.post('/keys', async (req, res) => {
    const { account } = await owner(req.user!.id);
    await withTransaction(async (db) => {
      await accounts.lockAccounts(db, [account.id]); // contagem não fura com pedidos simultâneos
      const { rows } = await db.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM pix_keys WHERE account_id = $1', [account.id]);
      if (rows[0].n >= MAX_RANDOM_KEYS) {
        throw new AppError(422, 'TOO_MANY_PIX_KEYS', `Limite de ${MAX_RANDOM_KEYS} chaves aleatórias`);
      }
      const key = randomUUID();
      await db.query('INSERT INTO pix_keys (account_id, key) VALUES ($1, $2)', [account.id, key]);
      await audit({ action: 'pix.key_created', actorId: req.user!.id, targetType: 'pix_key', targetId: key }, db);
    });
    res.status(201).json(await listKeys(req.user!.id));
  });

  router.delete('/keys/:id', async (req, res) => {
    const { id } = idSchema.parse(req.params);
    const { account } = await owner(req.user!.id);
    const { rowCount } = await pool.query('DELETE FROM pix_keys WHERE id = $1 AND account_id = $2', [id, account.id]);
    if (!rowCount) throw Errors.notFound('Chave Pix');
    await audit({ action: 'pix.key_deleted', actorId: req.user!.id, targetType: 'pix_key', targetId: id });
    res.status(204).end();
  });

  /** Contatos: favoritos e quem recebeu de mim nos últimos 90 dias. */
  router.get('/contacts', async (req, res) => {
    const { account } = await owner(req.user!.id);
    const { rows } = await pool.query<{ number: string; name: string; favorite: boolean; last_sent_at: string | null; times: number }>(
      `WITH recent AS (
         SELECT t.to_account_id AS id, MAX(t.created_at) AS last_sent_at, COUNT(*)::int AS times
           FROM transactions t
          WHERE t.from_account_id = $1 AND t.status = 'completed' AND t.created_at > now() - interval '90 days'
          GROUP BY t.to_account_id
       ), ids AS (
         SELECT id FROM recent UNION SELECT target_account_id FROM pix_favorites WHERE account_id = $1
       )
       SELECT a.number, u.name, (f.account_id IS NOT NULL) AS favorite, r.last_sent_at, COALESCE(r.times, 0) AS times
         FROM ids JOIN accounts a ON a.id = ids.id JOIN users u ON u.id = a.user_id
         LEFT JOIN recent r ON r.id = ids.id
         LEFT JOIN pix_favorites f ON f.account_id = $1 AND f.target_account_id = ids.id
        ORDER BY favorite DESC, r.last_sent_at DESC NULLS LAST
        LIMIT 12`,
      [account.id],
    );
    res.json(rows.map((r) => ({ accountNumber: r.number, name: r.name, favorite: r.favorite, lastSentAt: r.last_sent_at, times: r.times })));
  });

  router.put('/favorites/:number', async (req, res) => {
    const { number } = z.object({ number: z.string().regex(/^\d{6,12}$/) }).parse(req.params);
    const { account } = await owner(req.user!.id);
    const target = await accounts.findByNumber(pool, number);
    if (!target || target.id === account.id) throw Errors.notFound('Conta');
    await pool.query('INSERT INTO pix_favorites (account_id, target_account_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [account.id, target.id]);
    res.status(204).end();
  });

  router.delete('/favorites/:number', async (req, res) => {
    const { number } = z.object({ number: z.string().regex(/^\d{6,12}$/) }).parse(req.params);
    const { account } = await owner(req.user!.id);
    await pool.query(
      'DELETE FROM pix_favorites f USING accounts a WHERE f.account_id = $1 AND f.target_account_id = a.id AND a.number = $2',
      [account.id, number],
    );
    res.status(204).end();
  });

  /** Limites de Pix e transferências por período. Aumentar pede a senha de transação. */
  router.get('/limits', async (req, res) => {
    const { account } = await owner(req.user!.id);
    res.json({ dayCents: account.pix_day_limit_cents, nightCents: account.pix_night_limit_cents, maxDayCents: MAX_DAY, maxNightCents: MAX_NIGHT });
  });

  router.patch('/limits', async (req, res) => {
    const body = z
      .object({ dayCents: z.number().int().min(0).max(MAX_DAY), nightCents: z.number().int().min(0).max(MAX_NIGHT) })
      .parse(req.body);
    const { account } = await owner(req.user!.id);
    if (body.dayCents > account.pix_day_limit_cents || body.nightCents > account.pix_night_limit_cents) {
      await verifyPin(req.user!.id, req.header('X-Transaction-Pin') ?? undefined);
    }
    await pool.query('UPDATE accounts SET pix_day_limit_cents = $2, pix_night_limit_cents = $3 WHERE id = $1', [
      account.id,
      body.dayCents,
      body.nightCents,
    ]);
    await audit({
      action: 'pix.limits_changed',
      actorId: req.user!.id,
      targetType: 'account',
      targetId: account.id,
      metadata: { from: { day: account.pix_day_limit_cents, night: account.pix_night_limit_cents }, to: body },
    });
    res.json({ ...body, maxDayCents: MAX_DAY, maxNightCents: MAX_NIGHT });
  });

  return router;
}
