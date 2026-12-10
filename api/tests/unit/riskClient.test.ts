import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpRiskClient } from '../../src/modules/risk/riskClient.js';

const input = { fromAccountId: 'a', toAccountId: 'b', amountCents: 100, createdAt: new Date().toISOString() };

describe('httpRiskClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('devolve o score recebido do serviço antifraude', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ score: 42, reasons: ['HIGH_AMOUNT'] }))));
    await expect(httpRiskClient('http://antifraude').evaluate(input)).resolves.toEqual({
      score: 42,
      reasons: ['HIGH_AMOUNT'],
    });
  });

  it('manda para análise (score 100) se o serviço estiver fora do ar', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    const result = await httpRiskClient('http://antifraude').evaluate(input);
    expect(result).toEqual({ score: 100, reasons: ['ANTIFRAUD_UNAVAILABLE'] });
  });

  it('manda para análise se o serviço responder com erro', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('erro', { status: 500 })));
    const result = await httpRiskClient('http://antifraude').evaluate(input);
    expect(result.score).toBe(100);
  });
});
