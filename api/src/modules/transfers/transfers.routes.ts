import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../../middlewares/auth.js';
import { toTransactionDto, type TransferService } from './transfers.service.js';

const MAX_TRANSFER_CENTS = 100_000_000; // R$ 1.000.000,00 por operação

const transferSchema = z
  .object({
    amountCents: z.number().int('Use centavos inteiros').positive().max(MAX_TRANSFER_CENTS),
    toAccountNumber: z.string().regex(/^\d{6,12}$/).optional(),
    pixKey: z.string().trim().toLowerCase().pipe(z.email()).optional(),
    description: z.string().trim().max(140).optional(),
  })
  .refine((v) => Boolean(v.toAccountNumber) !== Boolean(v.pixKey), {
    message: 'Informe toAccountNumber ou pixKey (apenas um)',
    path: ['toAccountNumber'],
  });

const idempotencyKeySchema = z.string().trim().min(8).max(80).optional();

export function transferRoutes(service: TransferService): Router {
  const router = Router();
  router.use(authenticate, requireRole('customer'));

  router.post('/', async (req, res) => {
    const body = transferSchema.parse(req.body);
    const idempotencyKey = idempotencyKeySchema.parse(req.header('Idempotency-Key'));
    const { transaction, replayed } = await service.transfer({ ...body, userId: req.user!.id, idempotencyKey });
    res.status(replayed ? 200 : 201).json(toTransactionDto(transaction));
  });

  return router;
}
