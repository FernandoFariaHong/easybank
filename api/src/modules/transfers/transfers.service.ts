import { env } from '../../config/env.js';
import { pool, withTransaction } from '../../db/pool.js';
import { Errors } from '../../errors/AppError.js';
import * as accounts from '../accounts/accounts.repository.js';
import { audit } from '../audit/audit.js';
import * as ledger from '../ledger/ledger.js';
import { notify, userOfAccount } from '../notifications/notifications.js';
import type { RiskClient } from '../risk/riskClient.js';
import { assertCanTransfer, assertWithinLimit, decideStatus, pixPeriod } from './transfers.rules.js';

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

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function createTransferService(
  riskClient: RiskClient,
  threshold = env.RISK_REVIEW_THRESHOLD,
  now: () => Date = () => new Date(),
) {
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

        // Limite do período (diurno ou noturno), conferido com a conta travada
        const period = pixPeriod(now());
        const { rows: used } = await client.query<{ total: number }>(
          `SELECT COALESCE(SUM(amount_cents), 0)::bigint AS total FROM transactions
            WHERE from_account_id = $1 AND status <> 'rejected' AND created_at >= $2`,
          [from.id, period.start],
        );
        assertWithinLimit(lockedFrom, period.kind, used[0].total, input.amountCents);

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
        const tx = rows[0];

        // O valor sai da origem na hora. Se ficar em análise, fica retido até o gerente decidir.
        await ledger.post(client, {
          kind: tx.type,
          referenceId: tx.id,
          description: input.description,
          legs: [
            { accountId: from.id, amountCents: -input.amountCents },
            status === 'completed' ? { accountId: to.id, amountCents: input.amountCents } : { book: 'pix_review', amountCents: input.amountCents },
          ],
        });
        await audit(
          {
            action: tx.type === 'pix' ? 'pix.sent' : 'transfer.sent',
            actorId: input.userId,
            targetType: 'transaction',
            targetId: tx.id,
            metadata: { amountCents: input.amountCents, status, riskScore: risk.score },
          },
          client,
        );
        const fromName = await nameOfAccount(client, from.id);
        if (status === 'completed') {
          const receiver = await userOfAccount(client, to.id);
          if (receiver) {
            await notify(
              { userId: receiver, kind: 'pix_received', title: `Você recebeu ${brl.format(input.amountCents / 100)}`, body: `${tx.type === 'pix' ? 'Pix' : 'Transferência'} de ${fromName}`, link: '/' },
              client,
            );
          }
        } else {
          await notify(
            { userId: input.userId, kind: 'transfer_review', title: 'Transferência em análise', body: `${brl.format(input.amountCents / 100)} ficou em análise de segurança. Avisamos quando for liberada.`, link: '/' },
            client,
          );
        }
        return tx;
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
      // Libera o valor retido: para o destino (aprovado) ou de volta para a origem (rejeitado)
      await ledger.creditFrom(
        client,
        decision === 'approve' ? tx.to_account_id : tx.from_account_id,
        'pix_review',
        tx.amount_cents,
        decision === 'approve' ? 'review_approved' : 'review_rejected',
        tx.id,
      );
      await audit(
        { action: decision === 'approve' ? 'transfer.approved' : 'transfer.rejected', actorId: managerId, actorRole: 'manager', targetType: 'transaction', targetId: tx.id, metadata: { amountCents: tx.amount_cents } },
        client,
      );
      const sender = await userOfAccount(client, tx.from_account_id);
      const value = brl.format(tx.amount_cents / 100);
      if (sender) {
        await notify(
          decision === 'approve'
            ? { userId: sender, kind: 'transfer_approved', title: 'Transferência liberada', body: `Os ${value} em análise foram enviados.`, link: '/' }
            : { userId: sender, kind: 'transfer_rejected', title: 'Transferência recusada', body: `Os ${value} em análise voltaram para sua conta.`, link: '/' },
          client,
        );
      }
      if (decision === 'approve') {
        const receiver = await userOfAccount(client, tx.to_account_id);
        if (receiver) {
          await notify({ userId: receiver, kind: 'pix_received', title: `Você recebeu ${value}`, body: `Transferência de ${await nameOfAccount(client, tx.from_account_id)}`, link: '/' }, client);
        }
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

async function nameOfAccount(db: import('pg').PoolClient, accountId: string): Promise<string> {
  const { rows } = await db.query<{ name: string }>('SELECT u.name FROM accounts a JOIN users u ON u.id = a.user_id WHERE a.id = $1', [accountId]);
  return rows[0]?.name ?? 'outro cliente';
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
