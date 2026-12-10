const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export function formatCents(cents: number): string {
  return brl.format(cents / 100);
}

/**
 * Converte o que o usuário digitou ("1.234,56", "50", "0,5") em centavos inteiros.
 * Devolve null se o texto não for um valor válido.
 */
export function parseToCents(input: string): number | null {
  const clean = input.trim().replace(/^R\$\s*/, '');
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$/.test(clean)) return null;
  const [reais, centavos = ''] = clean.replace(/\./g, '').split(',');
  return Number(reais) * 100 + Number(centavos.padEnd(2, '0'));
}
