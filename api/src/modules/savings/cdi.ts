import { env } from '../../config/env.js';

export interface CdiInfo {
  annualRate: number; // % ao ano, ex.: 13.65
  referenceDate: string | null; // data da taxa no Banco Central (DD/MM/AAAA)
  source: 'bcb' | 'fallback';
}

export interface CdiProvider {
  current(): Promise<CdiInfo>;
}

/** Taxa fixa, para testes e para rodar sem internet. */
export function fixedCdi(annualRate: number): CdiProvider {
  return { current: async () => ({ annualRate, referenceDate: null, source: 'fallback' }) };
}

// Série 4389 do SGS: CDI anualizado (base 252 dias úteis). API pública e gratuita do Banco Central.
const BCB_URL = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.4389/dados/ultimos/1?formato=json';
const CACHE_MS = 6 * 60 * 60 * 1000; // a taxa muda no máximo uma vez por dia

/**
 * Busca o CDI no Banco Central com cache em memória.
 * Se a API falhar, usa a última taxa conhecida ou CDI_FALLBACK_RATE: a caixinha nunca para por isso.
 */
export function bcbCdi(fallbackRate = env.CDI_FALLBACK_RATE, timeoutMs = 3000): CdiProvider {
  let cached: { info: CdiInfo; at: number } | null = null;

  return {
    async current() {
      if (cached && Date.now() - cached.at < CACHE_MS) return cached.info;
      try {
        const response = await fetch(BCB_URL, { signal: AbortSignal.timeout(timeoutMs) });
        if (!response.ok) throw new Error(`status ${response.status}`);
        const [last] = (await response.json()) as { data: string; valor: string }[];
        const annualRate = Number(last?.valor);
        if (!Number.isFinite(annualRate) || annualRate <= 0) throw new Error('valor inválido');
        cached = { info: { annualRate, referenceDate: last.data, source: 'bcb' }, at: Date.now() };
        return cached.info;
      } catch {
        return cached?.info ?? { annualRate: fallbackRate, referenceDate: null, source: 'fallback' };
      }
    },
  };
}
