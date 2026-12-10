/**
 * Leitura da linha digitável de boleto bancário (47 dígitos, padrão Febraban).
 * Confere os dígitos verificadores dos 3 campos (módulo 10) e o geral (módulo 11),
 * e extrai banco, vencimento e valor.
 */

// Desde 22/02/2025 o fator de vencimento recomeçou em 1000
const FACTOR_BASE = Date.UTC(2025, 1, 22);
const DAY = 86_400_000;

export function mod10(digits: string): number {
  let sum = 0;
  let weight = 2;
  for (let i = digits.length - 1; i >= 0; i--) {
    const product = Number(digits[i]) * weight;
    sum += Math.floor(product / 10) + (product % 10);
    weight = weight === 2 ? 1 : 2;
  }
  return (10 - (sum % 10)) % 10;
}

/** DV geral do código de barras (43 dígitos sem o próprio DV). */
export function mod11(digits: string): number {
  let sum = 0;
  let weight = 2;
  for (let i = digits.length - 1; i >= 0; i--) {
    sum += Number(digits[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const dv = 11 - (sum % 11);
  return dv === 0 || dv === 10 || dv === 11 ? 1 : dv;
}

export interface ParsedBoleto {
  bankCode: string;
  amountCents: number;
  dueDate: string | null;
  barcode: string;
}

export function parseBoleto(input: string): ParsedBoleto | null {
  const d = input.replace(/\D/g, '');
  if (d.length !== 47) return null;
  const f1 = d.slice(0, 9);
  const f2 = d.slice(10, 20);
  const f3 = d.slice(21, 31);
  if (mod10(f1) !== Number(d[9]) || mod10(f2) !== Number(d[20]) || mod10(f3) !== Number(d[31])) return null;

  const barcode = d.slice(0, 4) + d[32] + d.slice(33, 47) + d.slice(4, 9) + f2 + f3;
  if (mod11(barcode.slice(0, 4) + barcode.slice(5)) !== Number(barcode[4])) return null;

  const factor = Number(d.slice(33, 37));
  return {
    bankCode: d.slice(0, 3),
    amountCents: Number(d.slice(37, 47)),
    dueDate: factor === 0 ? null : new Date(FACTOR_BASE + (factor - 1000) * DAY).toISOString().slice(0, 10),
    barcode,
  };
}

/** Monta uma linha digitável válida (usada no boleto de exemplo e nos testes). */
export function buildBoleto(input: { bankCode: string; amountCents: number; dueDate: string; freeField: string }): string {
  const factor = Math.round((Date.parse(`${input.dueDate}T00:00:00Z`) - FACTOR_BASE) / DAY) + 1000;
  const tail = String(factor).padStart(4, '0') + String(input.amountCents).padStart(10, '0');
  const free = input.freeField.padStart(25, '0').slice(0, 25);
  const head = `${input.bankCode}9`;
  const dv = mod11(head + tail + free);
  const f1 = head + free.slice(0, 5);
  const f2 = free.slice(5, 15);
  const f3 = free.slice(15, 25);
  return `${f1}${mod10(f1)}${f2}${mod10(f2)}${f3}${mod10(f3)}${dv}${tail}`;
}
