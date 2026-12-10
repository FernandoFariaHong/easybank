import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import { requirePin } from '../auth/pin.js';
import type { CardService } from './card.service.js';

const monthSchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/, 'Use AAAA-MM-01') });
const amountSchema = z.object({ amountCents: z.number().int('Use centavos inteiros').positive().max(100_000_000) });

export function cardRoutes(service: CardService): Router {
  const router = Router();
  router.use(authenticate, requireRole('customer'));

  router.get('/', async (req, res) => {
    res.json(await service.summary(req.user!.id));
  });

  router.get('/invoices/:month', async (req, res) => {
    const { month } = monthSchema.parse(req.params);
    res.json(await service.invoice(req.user!.id, month));
  });

  router.post('/invoices/:month/pay', requirePin, async (req, res) => {
    const { month } = monthSchema.parse(req.params);
    const { amountCents } = amountSchema.parse(req.body);
    res.json(await service.pay(req.user!.id, month, amountCents));
  });

  router.get('/invoices/:month/installments', async (req, res) => {
    const { month } = monthSchema.parse(req.params);
    res.json(await service.installmentOptions(req.user!.id, month));
  });

  router.post('/invoices/:month/installments', requirePin, async (req, res) => {
    const { month } = monthSchema.parse(req.params);
    const { count } = z.object({ count: z.number().int().min(2).max(12) }).parse(req.body);
    res.json(await service.payInInstallments(req.user!.id, month, count));
  });

  router.patch('/', async (req, res) => {
    const body = z.object({ blocked: z.boolean().optional(), limitCents: z.number().int().positive().optional() }).parse(req.body);
    if (body.blocked !== undefined) await service.setBlocked(req.user!.id, body.blocked);
    if (body.limitCents !== undefined) await service.setLimit(req.user!.id, body.limitCents);
    res.json(await service.summary(req.user!.id));
  });

  router.post('/virtual', requirePin, async (req, res) => {
    res.status(201).json(await service.createVirtual(req.user!.id));
  });

  return router;
}
