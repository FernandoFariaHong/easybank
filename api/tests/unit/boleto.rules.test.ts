import { describe, expect, it } from 'vitest';
import { buildBoleto, mod10, mod11, parseBoleto } from '../../src/modules/payments/boleto.rules.js';

describe('boleto (linha digitável)', () => {
  it('calcula os dígitos verificadores módulo 10 e 11', () => {
    expect(mod10('001900000')).toBe(9);
    expect(mod11('0019')).toBeGreaterThanOrEqual(1);
  });

  it('lê banco, valor e vencimento de uma linha montada', () => {
    const code = buildBoleto({ bankCode: '341', amountCents: 12_345, dueDate: '2026-12-20', freeField: '1234567890123456789012345' });
    expect(code).toHaveLength(47);
    expect(parseBoleto(code)).toMatchObject({ bankCode: '341', amountCents: 12_345, dueDate: '2026-12-20' });
  });

  it('aceita a linha com pontos e espaços', () => {
    const code = buildBoleto({ bankCode: '001', amountCents: 500, dueDate: '2027-01-05', freeField: '42' });
    const formatted = `${code.slice(0, 5)}.${code.slice(5, 10)} ${code.slice(10, 15)}.${code.slice(15, 21)} ${code.slice(21)}`;
    expect(parseBoleto(formatted)?.amountCents).toBe(500);
  });

  it('recusa tamanho errado e dígito verificador errado', () => {
    const code = buildBoleto({ bankCode: '001', amountCents: 500, dueDate: '2027-01-05', freeField: '42' });
    expect(parseBoleto(code.slice(1))).toBeNull();
    const wrongDv = code.slice(0, 9) + String((Number(code[9]) + 1) % 10) + code.slice(10);
    expect(parseBoleto(wrongDv)).toBeNull();
    const wrongValue = code.slice(0, 46) + String((Number(code[46]) + 1) % 10); // muda o valor: DV geral não bate
    expect(parseBoleto(wrongValue)).toBeNull();
  });
});
