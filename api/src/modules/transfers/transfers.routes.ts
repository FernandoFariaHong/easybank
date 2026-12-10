import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import { requirePin } from '../auth/pin.js';
import { toTransactionDto, type TransferService } from './transfers.service.js';

const MAX_TRANSFER_CENTS = 100_000_000; // R$ 1.000.000,00 por operação

const transferSchema = z
  .object({
    amountCents: z.number().int('Use centavos inteiros').positive().max(MAX_TRANSFER_CENTS),
    toAccountNumber: z.string().regex(/^\d{6,12}$/).optional(),
    // Chave Pix: e-mail ou chave aleatória (UUID)
    pixKey: z.string().trim().toLowerCase().pipe(z.union([z.email(), z.uuid()])).optional(),
    description: z.string().trim().max(140).optional(),
  })
  .refine((v) => Boolean(v.toAccountNumber) !== Boolean(v.pixKey), {
    message: 'Informe toAccountNumber ou pixKey (apenas um)',
    path: ['toAccountNumber'],
  });

const idempotencyKeySchema = z.string().trim().min(8).max(80).optional();

export function transferRoutes(service: TransferService, limit: RequestHandler): Router {
  const router = Router();
  router.use(authenticate, requireRole('customer'));
  router.use(limit);

  router.post('/', requirePin, async (req, res) => {
    const body = transferSchema.parse(req.body);
    const idempotencyKey = idempotencyKeySchema.parse(req.header('Idempotency-Key'));
    const { transaction, replayed } = await service.transfer({ ...body, userId: req.user!.id, idempotencyKey });
    res.status(replayed ? 200 : 201).json(toTransactionDto(transaction));
  });

  return router;
}
