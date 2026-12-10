import type { DbClient } from '../../db/pool.js';

/**
 * Extrato montado a partir do livro-razão: cada linha que mexeu no saldo da conta
 * aparece aqui, inclusive caixinhas, bônus e devoluções. Nada some nem é recalculado.
 */
export type StatementType = 'pix' | 'transfer' | 'boleto' | 'recharge' | 'card_invoice' | 'savings' | 'bonus' | 'refund';
export const STATEMENT_TYPES = ['pix', 'transfer', 'boleto', 'recharge', 'card_invoice', 'savings', 'bonus', 'refund'] as const;

export interface StatementFilters {
  limit: number;
  offset: number;
  from?: string;
  to?: string;
  direction?: 'in' | 'out';
  types?: StatementType[];
  q?: string;
}

const KINDS: Record<StatementType, string[]> = {
  pix: ['pix'],
  transfer: ['transfer'],
  boleto: ['boleto'],
  recharge: ['recharge'],
  card_invoice: ['card_invoice'],
  savings: ['savings_deposit', 'savings_withdraw'],
  bonus: ['welcome_bonus', 'opening_balance'],
  refund: ['review_rejected'],
};

interface Row {
  id: string;
  journal_id: string;
  kind: string;
  reference_id: string | null;
  journal_description: string | null;
  amount_cents: number;
  created_at: string;
  tx_id: string | null;
  tx_type: 'pix' | 'transfer' | null;
  tx_status: 'completed' | 'pending_review' | 'rejected' | null;
  tx_description: string | null;
  counterpart_name: string | null;
  counterpart_account: string | null;
  bill_description: string | null;
  bill_reference: string | null;
}

const SELECT = `
  SELECT l.id::text AS id, j.id AS journal_id, j.kind, j.reference_id, j.description AS journal_description,
         l.amount_cents, l.created_at,
         t.id AS tx_id, t.type AS tx_type, t.status AS tx_status, t.description AS tx_description,
         cu.name AS counterpart_name, ca.number AS counterpart_account,
         b.description AS bill_description, b.reference AS bill_reference
    FROM ledger_lines l
    JOIN ledger_journals j ON j.id = l.journal_id
    LEFT JOIN transactions t ON t.id = j.reference_id AND j.kind IN ('pix', 'transfer', 'review_approved', 'review_rejected')
    LEFT JOIN accounts ca ON ca.id = CASE WHEN t.from_account_id = $1 THEN t.to_account_id ELSE t.from_account_id END
    LEFT JOIN users cu ON cu.id = ca.user_id
    LEFT JOIN bill_payments b ON b.id = j.reference_id AND j.kind IN ('boleto', 'recharge', 'card_invoice')
   WHERE l.account_id = $1`;

function typeOf(r: Row): StatementType {
  switch (r.kind) {
    case 'review_approved':
      return r.tx_type ?? 'transfer';
    case 'review_rejected':
      return 'refund';
    case 'savings_deposit':
    case 'savings_withdraw':
      return 'savings';
    case 'welcome_bonus':
    case 'opening_balance':
      return 'bonus';
    default:
      return r.kind as StatementType;
  }
}

function toItem(r: Row) {
  const type = typeOf(r);
  const direction: 'in' | 'out' = r.amount_cents > 0 ? 'in' : 'out';
  // Quem enviou vê o status da transferência; o crédito liberado depois já entra concluído
  const status =
    (r.kind === 'pix' || r.kind === 'transfer') && direction === 'out' ? (r.tx_status ?? 'completed') : 'completed';
  const name =
    type === 'refund'
      ? `Devolução do Pix para ${r.counterpart_name ?? 'outro cliente'}`
      : (r.counterpart_name ?? r.bill_description ?? r.journal_description ?? 'Movimentação');
  return {
    id: r.id,
    direction,
    amountCents: Math.abs(r.amount_cents),
    type,
    status,
    description: r.tx_description,
    counterpart: { name, accountNumber: r.counterpart_account ?? '' },
    createdAt: r.created_at,
  };
}

export async function getStatement(db: DbClient, accountId: string, f: StatementFilters) {
  const params: unknown[] = [accountId];
  const where: string[] = [];
  const add = (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
  if (f.from) where.push(`l.created_at >= (${add(f.from)}::date::timestamp AT TIME ZONE 'America/Sao_Paulo')`);
  if (f.to) where.push(`l.created_at < ((${add(f.to)}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')`);
  if (f.direction) where.push(f.direction === 'in' ? 'l.amount_cents > 0' : 'l.amount_cents < 0');
  if (f.types?.length) {
    const kinds = f.types.flatMap((t) => KINDS[t]);
    const txTypes = f.types.filter((t) => t === 'pix' || t === 'transfer');
    // Crédito liberado depois da análise conta como Pix/transferência recebida
    if (txTypes.length) kinds.push('review_approved');
    where.push(`j.kind = ANY(${add(kinds)}::text[])`);
    if (txTypes.length === 1) where.push(`(j.kind <> 'review_approved' OR t.type = ${add(txTypes[0])})`);
  }
  if (f.q) {
    const p = add(`%${f.q.replace(/[%_]/g, (c) => `\\${c}`)}%`);
    where.push(`(cu.name ILIKE ${p} OR b.description ILIKE ${p} OR j.description ILIKE ${p} OR t.description ILIKE ${p})`);
  }
  const limit = add(f.limit);
  const offset = add(f.offset);
  const { rows } = await db.query<Row>(
    `${SELECT} ${where.map((w) => `AND ${w}`).join(' ')}
     ORDER BY l.created_at DESC, l.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
  return rows.map(toItem);
}

/** Uma linha do extrato com tudo o que vai no comprovante. */
export async function getStatementItem(db: DbClient, accountId: string, lineId: string) {
  const { rows } = await db.query<Row>(`${SELECT} AND l.id = $2`, [accountId, lineId]);
  const r = rows[0];
  if (!r) return undefined;
  const { rows: me } = await db.query<{ name: string; number: string }>(
    'SELECT u.name, a.number FROM accounts a JOIN users u ON u.id = a.user_id WHERE a.id = $1',
    [accountId],
  );
  const item = toItem(r);
  const self = { name: me[0].name, accountNumber: me[0].number, branch: '0001', bank: 'EasyBank' };
  const other = r.counterpart_account
    ? { name: r.counterpart_name ?? '', accountNumber: r.counterpart_account, branch: '0001', bank: 'EasyBank' }
    : null;
  return {
    ...item,
    // Código de autenticação do comprovante: o lançamento no livro-razão
    authentication: r.journal_id.replace(/-/g, '').toUpperCase(),
    transactionId: r.tx_id ?? r.reference_id,
    from: item.direction === 'out' ? self : other,
    to: item.direction === 'out' ? other : self,
    barcode: r.kind === 'boleto' ? r.bill_reference : null,
  };
}
