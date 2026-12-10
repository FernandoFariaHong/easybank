import { describe, expect, it } from 'vitest';
import { businessDaysBetween, todayInSaoPaulo, yieldCents } from '../../src/modules/savings/savings.rules.js';

describe('businessDaysBetween', () => {
  it('conta só dias úteis, sem incluir o dia inicial', () => {
    // 2026-12-04 é sexta: sáb, dom, seg = 1 dia útil
    expect(businessDaysBetween('2026-12-04', '2026-12-07')).toBe(1);
    expect(businessDaysBetween('2026-12-07', '2026-12-14')).toBe(5);
    expect(businessDaysBetween('2026-12-07', '2026-12-07')).toBe(0);
  });
});

describe('yieldCents', () => {
  it('rende 100% do CDI em 252 dias úteis', () => {
    expect(yieldCents(100_000, 13.65, 252)).toBe(13_650);
  });

  it('juros compostos por dia útil e arredonda para baixo', () => {
    // R$ 1.000 a 13,65% a.a. por 1 dia útil = 0,5083... reais
    expect(yieldCents(100_000, 13.65, 1)).toBe(50);
  });

  it('não rende sem saldo ou sem dias', () => {
    expect(yieldCents(0, 13.65, 10)).toBe(0);
    expect(yieldCents(100_000, 13.65, 0)).toBe(0);
  });
});

describe('todayInSaoPaulo', () => {
  it('usa o fuso de São Paulo', () => {
    // 02:00 UTC ainda é o dia anterior em São Paulo (UTC-3)
    expect(todayInSaoPaulo(new Date('2026-12-10T02:00:00Z'))).toBe('2026-12-09');
  });
});
