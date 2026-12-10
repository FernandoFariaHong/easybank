import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import type { SavingsService } from './savings.service.js';

const MAX_CENTS = 100_000_000; // R$ 1.000.000,00 por operação

const createSchema = z.object({
  name: z.string().trim().min(1).max(40),
  goalCents: z.number().int().positive().max(1_000_000_000).optional(),
});
const amountSchema = z.object({ amountCents: z.number().int('Use centavos inteiros').positive().max(MAX_CENTS) });
const idSchema = z.object({ id: z.uuid() });

export function savingsRoutes(service: SavingsService): Router {
  const router = Router();
  router.use(authenticate, requireRole('customer'));

  // Taxa usada no rendimento (CDI do Banco Central)
  router.get('/rate', async (_req, res) => {
    const info = await service.cdi.current();
    res.json({ cdiAnnualRate: info.annualRate, referenceDate: info.referenceDate, source: info.source, percentOfCdi: 100 });
  });

  router.get('/', async (req, res) => {
    res.json({ items: await service.list(req.user!.id) });
  });

  router.post('/', async (req, res) => {
    res.status(201).json(await service.create(req.user!.id, createSchema.parse(req.body)));
  });

  router.post('/:id/deposit', async (req, res) => {
    const { id } = idSchema.parse(req.params);
    const { amountCents } = amountSchema.parse(req.body);
    res.json(await service.move(req.user!.id, id, 'deposit', amountCents));
  });

  router.post('/:id/withdraw', async (req, res) => {
    const { id } = idSchema.parse(req.params);
    const { amountCents } = amountSchema.parse(req.body);
    res.json(await service.move(req.user!.id, id, 'withdraw', amountCents));
  });

  router.get('/:id/movements', async (req, res) => {
    const { id } = idSchema.parse(req.params);
    res.json({ items: await service.movements(req.user!.id, id) });
  });

  router.delete('/:id', async (req, res) => {
    const { id } = idSchema.parse(req.params);
    await service.remove(req.user!.id, id);
    res.status(204).end();
  });

  return router;
}
