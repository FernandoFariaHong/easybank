/** Regras puras do rendimento das caixinhas (fáceis de testar, sem banco). */

/** Data de hoje no fuso de São Paulo, no formato 'YYYY-MM-DD'. */
export function todayInSaoPaulo(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now);
}

/** Dias úteis (seg. a sex.) no intervalo (from, to]. Feriados não são considerados. */
export function businessDaysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  let count = 0;
  for (let t = start + 86_400_000; t <= end; t += 86_400_000) {
    const weekday = new Date(t).getUTCDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
}

/**
 * Rendimento de 100% do CDI, juros compostos por dia útil (base 252, como o mercado).
 * Arredonda para baixo: o banco nunca credita centavo que não rendeu.
 */
export function yieldCents(balanceCents: number, annualRatePct: number, businessDays: number): number {
  if (balanceCents <= 0 || businessDays <= 0) return 0;
  const factor = Math.pow(1 + annualRatePct / 100, businessDays / 252);
  return Math.floor(balanceCents * (factor - 1));
}
