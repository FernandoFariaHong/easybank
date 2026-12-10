/** Regras de fatura do cartão. Datas sempre em texto 'YYYY-MM-DD' (dia civil de São Paulo). */

export type InvoiceStatus = 'open' | 'closed' | 'paid' | 'overdue';

const pad = (n: number) => String(n).padStart(2, '0');

function addMonths(year: number, month: number, delta: number) {
  const total = year * 12 + (month - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

/**
 * Em qual fatura entra uma compra: a partir do dia de fechamento ela já vai para a do mês seguinte.
 * Retorna o 1º dia do mês de vencimento ('YYYY-MM-01').
 */
export function invoiceMonthFor(date: string, closingDay: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const { year, month } = d >= closingDay ? addMonths(y, m, 1) : { year: y, month: m };
  return `${year}-${pad(month)}-01`;
}

export function closingDate(invoiceMonth: string, closingDay: number): string {
  return `${invoiceMonth.slice(0, 8)}${pad(closingDay)}`;
}

export function dueDate(invoiceMonth: string, dueDay: number): string {
  return `${invoiceMonth.slice(0, 8)}${pad(dueDay)}`;
}

export function invoiceStatus(input: {
  invoiceMonth: string;
  closingDay: number;
  dueDay: number;
  today: string;
  totalCents: number;
  paidCents: number;
}): InvoiceStatus {
  const settled = input.paidCents >= input.totalCents;
  if (input.today < closingDate(input.invoiceMonth, input.closingDay)) return 'open';
  if (settled) return 'paid';
  return input.today <= dueDate(input.invoiceMonth, input.dueDay) ? 'closed' : 'overdue';
}
