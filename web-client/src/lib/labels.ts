import type { Invoice, InvoiceStatus, StatementItem } from './api';

/** Texto de cada linha do extrato. */
export function statementTitle(item: StatementItem): string {
  switch (item.type) {
    case 'pix':
    case 'transfer':
      return `${item.type === 'pix' ? 'Pix' : 'Transferência'} ${item.direction === 'in' ? 'recebido(a) de' : 'para'} ${item.counterpart.name}`;
    case 'boleto':
      return `Boleto pago: ${item.counterpart.name}`;
    case 'savings':
      return item.counterpart.name; // "Guardado em ..." ou "Resgate de ..."
    default:
      return item.counterpart.name; // recarga e fatura já vêm descritas
  }
}

export const INVOICE_STATUS: Record<InvoiceStatus, string> = {
  open: 'Aberta',
  closed: 'Fechada',
  paid: 'Paga',
  overdue: 'Vencida',
};

/**
 * Nome da situação como o cliente entende: a fatura fechada que falta pagar é a "Atual";
 * a aberta é "Futura" enquanto houver uma atual, e "Atual" quando não houver.
 */
export function invoiceStatusLabel(invoice: Invoice, all: Invoice[]): string {
  if (invoice.status === 'closed') return 'Atual';
  if (invoice.status === 'open') return all.some((i) => i.status === 'closed') ? 'Futura' : 'Atual';
  return INVOICE_STATUS[invoice.status];
}

const dateOnly = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', timeZone: 'UTC' });
/** 'AAAA-MM-DD' → '10 de dez.' sem erro de fuso. */
export const formatDay = (iso: string) => dateOnly.format(new Date(`${iso}T00:00:00Z`));

export const STATEMENT_TYPE_LABEL: Record<StatementItem['type'], string> = {
  pix: 'Pix',
  transfer: 'Transferência',
  boleto: 'Boleto',
  recharge: 'Recarga',
  card_invoice: 'Fatura do cartão',
  savings: 'Caixinha',
  bonus: 'Crédito',
  refund: 'Devolução',
};

export const STATUS_LABEL: Record<StatementItem['status'], string> = {
  completed: 'Concluída',
  pending_review: 'Em análise',
  rejected: 'Recusada',
};
