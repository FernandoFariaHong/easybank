import { env } from '../../config/env.js';

export interface RiskInput {
  transactionId?: string;
  fromAccountId: string;
  toAccountId: string;
  amountCents: number;
  createdAt: string;
}

export interface RiskResult {
  score: number; // 0 (sem risco) a 100 (risco máximo)
  reasons: string[];
}

export interface RiskClient {
  evaluate(input: RiskInput): Promise<RiskResult>;
}

/** Usado enquanto o serviço antifraude (etapa 2) não está configurado. */
export const noRiskClient: RiskClient = {
  evaluate: async () => ({ score: 0, reasons: [] }),
};

/**
 * Cliente HTTP do serviço antifraude em Python.
 * Política "fail-safe": se o serviço cair ou demorar, a transferência vai para análise
 * manual em vez de ser aprovada sem checagem.
 */
export function httpRiskClient(baseUrl: string, timeoutMs = 2000): RiskClient {
  return {
    async evaluate(input) {
      try {
        const response = await fetch(`${baseUrl}/score`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) throw new Error(`status ${response.status}`);
        const body = (await response.json()) as RiskResult;
        return { score: Number(body.score), reasons: body.reasons ?? [] };
      } catch {
        return { score: 100, reasons: ['ANTIFRAUD_UNAVAILABLE'] };
      }
    },
  };
}

export const defaultRiskClient: RiskClient = env.ANTIFRAUD_URL ? httpRiskClient(env.ANTIFRAUD_URL) : noRiskClient;
