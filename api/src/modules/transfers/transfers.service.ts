import { env } from '../../config/env.js';
import { pool, withTransaction } from '../../db/pool.js';
import { Errors } from '../../errors/AppError.js';
import * as accounts from '../accounts/accounts.repository.js';
import type { RiskClient } from '../risk/riskClient.js';
import { assertCanTransfer, decideStatus } from './transfers.rules.js';

export interface TransferInput {
  userId: string;
  amountCents: number;
  toAccountNumber?: string;
  pixKey?: string;
  description?: string;
  idempotencyKey?: string;
}

export interface Transaction {
  id: string;
  from_account_id: string;
  to_account_id: string;
  amount_cents: number;
  type: 'transfer' | 'pix';
  status: 'completed' | 'pending_review' | 'rejected';
  risk_score: number | null;
  risk_reasons: string[];
  description: string | null;
  created_at: string;
}

const TX_COLUMNS =
  'id, from_account_id, to_account_id, amount_cents, type, status, risk_score, risk_reasons, description, created_at';

export function createTransferService(riskClient: RiskClient, threshold = env.RISK_REVIEW_THRESHOLD) {
  async function findByIdempotencyKey(fromAccountId: string, key: string): Promise<Transaction | undefined> {
    const { rows } = await pool.query<Transaction>(
      `SELECT ${TX_COLUMNS} FROM transactions WHERE from_account_id = $1 AND idempotency_key = $2`,
      [fromAccountId, key],
    );
    return rows[0];
  }

  async function transfer(input: TransferInput): Promise<{ transaction: Transaction; replayed: boolean }> {
    const from = await accounts.findByUserId(pool, input.userId);
    if (!from) throw Errors.notFound('Conta de origem');

    // Repetição da mesma requisição (ex.: duplo clique, retry de rede): devolve o resultado original
    if (input.idempotencyKey) {
      const previous = await findByIdempotencyKey(from.id, input.idempotencyKey);
      if (previous) return { transaction: previous, replayed: true };
    }

    const to = input.pixKey
      ? await accounts.findByPixKey(pool, input.pixKey)
      : await accounts.findByNumber(pool, input.toAccountNumber!);
    if (!to) throw Errors.notFound('Conta de destino');

    // Validação rápida antes de chamar o antifraude (a definitiva é feita com as contas travadas)
    assertCanTransfer(from, to, input.amountCents);

    // A consulta de risco fica FORA da transação do banco, para não segurar locks durante uma chamada HTTP
    const risk = await riskClient.evaluate({
      fromAccountId: from.id,
      toAccountId: to.id,
      amountCents: input.amountCents,
      createdAt: new Date().toISOString(),
    });
    const status = decideStatus(risk.score, threshold);

    try {
      const transaction = await withTransaction(async (client) => {
        const locked = await accounts.lockAccounts(client, [from.id, to.id]);
        const lockedFrom = locked.get(from.id)!;
        const lockedTo = locked.get(to.id)!;
        assertCanTransfer(lockedFrom, lockedTo, input.amountCents);

        // O valor sai da origem na hora. Se ficar em análise, só entra no destino quando o gerente aprovar.
        await accounts.addToBalance(client, from.id, -input.amountCents);
        if (status === 'completed') await accounts.addToBalance(client, to.id, input.amountCents);

        const { rows } = await client.query<Transaction>(
          `INSERT INTO transactions
             (from_account_id, to_account_id, amount_cents, type, status, risk_score, risk_reasons, description, idempotency_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING ${TX_COLUMNS}`,
          [
            from.id,
            to.id,
            input.amountCents,
            input.pixKey ? 'pix' : 'transfer',
            status,
            risk.score,
            risk.reasons,
            input.description ?? null,
            input.idempotencyKey ?? null,
          ],
        );
        return rows[0];
      });
      return { transaction, replayed: false };
    } catch (error) {
      // Duas requisições simultâneas com a mesma chave: a segunda perde no UNIQUE e devolve a primeira
      if ((error as { code?: string }).code === '23505' && input.idempotencyKey) {
        const previous = await findByIdempotencyKey(from.id, input.idempotencyKey);
        if (previous) return { transaction: previous, replayed: true };
      }
      throw error;
    }
  }

  /** Gerente aprova: credita o destino. Gerente rejeita: devolve o valor à origem. */
  async function review(transactionId: string, managerId: string, decision: 'approve' | 'reject'): Promise<Transaction> {
    return withTransaction(async (client) => {
      const { rows } = await client.query<Transaction>(
        `SELECT ${TX_COLUMNS} FROM transactions WHERE id = $1 FOR UPDATE`,
        [transactionId],
      );
      const tx = rows[0];
      if (!tx) throw Errors.notFound('Transação');
      if (tx.status !== 'pending_review') throw Errors.notPendingReview();

      await accounts.lockAccounts(client, [tx.from_account_id, tx.to_account_id]);
      if (decision === 'approve') {
        await accounts.addToBalance(client, tx.to_account_id, tx.amount_cents);
      } else {
        await accounts.addToBalance(client, tx.from_account_id, tx.amount_cents);
      }

      const updated = await client.query<Transaction>(
        `UPDATE transactions SET status = $2, reviewed_by = $3, reviewed_at = now()
          WHERE id = $1 RETURNING ${TX_COLUMNS}`,
        [transactionId, decision === 'approve' ? 'completed' : 'rejected', managerId],
      );
      return updated.rows[0];
    });
  }

  return { transfer, review };
}

export type TransferService = ReturnType<typeof createTransferService>;

export function toTransactionDto(tx: Transaction) {
  return {
    id: tx.id,
    fromAccountId: tx.from_account_id,
    toAccountId: tx.to_account_id,
    amountCents: tx.amount_cents,
    type: tx.type,
    status: tx.status,
    riskScore: tx.risk_score,
    riskReasons: tx.risk_reasons,
    description: tx.description,
    createdAt: tx.created_at,
  };
}
