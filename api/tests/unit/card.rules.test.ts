import { describe, expect, it } from 'vitest';
import { dueDate, invoiceMonthFor, invoiceStatus } from '../../src/modules/card/card.rules.js';

describe('fatura do cartão', () => {
  it('compra antes do fechamento entra na fatura do mês; no dia do fechamento já vai para a próxima', () => {
    expect(invoiceMonthFor('2026-12-02', 3)).toBe('2026-12-01');
    expect(invoiceMonthFor('2026-12-03', 3)).toBe('2027-01-01');
    expect(invoiceMonthFor('2026-12-31', 3)).toBe('2027-01-01');
  });

  it('vence no dia escolhido do mês da fatura', () => {
    expect(dueDate('2027-01-01', 10)).toBe('2027-01-10');
  });

  it('status: aberta, fechada, paga e vencida', () => {
    const base = { invoiceMonth: '2026-12-01', closingDay: 3, dueDay: 10, totalCents: 10_000 };
    expect(invoiceStatus({ ...base, today: '2026-12-02', paidCents: 0 })).toBe('open');
    expect(invoiceStatus({ ...base, today: '2026-12-03', paidCents: 0 })).toBe('closed');
    expect(invoiceStatus({ ...base, today: '2026-12-10', paidCents: 0 })).toBe('closed');
    expect(invoiceStatus({ ...base, today: '2026-12-11', paidCents: 5_000 })).toBe('overdue');
    expect(invoiceStatus({ ...base, today: '2026-12-11', paidCents: 10_000 })).toBe('paid');
  });
});
