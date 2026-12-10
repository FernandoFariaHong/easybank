import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import { requirePin } from '../auth/pin.js';
import { OPERATORS, RECHARGE_AMOUNTS, type PaymentsService } from './payments.service.js';

const codeSchema = z.object({ code: z.string().trim().min(1).max(80), description: z.string().trim().max(60).optional() });
const rechargeSchema = z.object({
  operator: z.enum(OPERATORS),
  phone: z
    .string()
    .transform((v) => v.replace(/\D/g, ''))
    .pipe(z.string().regex(/^[1-9]\d9\d{8}$/, 'Celular com DDD, 11 números')),
  amountCents: z.number().int().refine((v) => RECHARGE_AMOUNTS.includes(v), 'Valor de recarga indisponível'),
});

export function paymentRoutes(service: PaymentsService): Router {
  const router = Router();
  router.use(authenticate, requireRole('customer'));

  router.get('/boleto/example', (_req, res) => {
    res.json(service.exampleBoleto());
  });

  router.post('/boleto/preview', (req, res) => {
    res.json(service.previewBoleto(codeSchema.parse(req.body).code));
  });

  router.post('/boleto', requirePin, async (req, res) => {
    const { code, description } = codeSchema.parse(req.body);
    res.status(201).json(await service.payBoleto(req.user!.id, code, description));
  });

  router.get('/recharge/options', (_req, res) => {
    res.json({ operators: OPERATORS, amounts: RECHARGE_AMOUNTS });
  });

  router.post('/recharge', requirePin, async (req, res) => {
    res.status(201).json(await service.recharge(req.user!.id, rechargeSchema.parse(req.body)));
  });

  return router;
}
