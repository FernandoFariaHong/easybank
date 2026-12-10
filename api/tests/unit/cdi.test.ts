import { afterEach, describe, expect, it, vi } from 'vitest';
import { bcbCdi } from '../../src/modules/savings/cdi.js';

afterEach(() => vi.unstubAllGlobals());

describe('bcbCdi', () => {
  it('lê a taxa do Banco Central e guarda em cache', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify([{ data: '09/12/2026', valor: '13.65' }])));
    vi.stubGlobal('fetch', fetchMock);
    const cdi = bcbCdi(10);
    expect(await cdi.current()).toEqual({ annualRate: 13.65, referenceDate: '09/12/2026', source: 'bcb' });
    await cdi.current();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('usa a taxa reserva se o Banco Central estiver fora do ar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await bcbCdi(12.5).current()).toEqual({ annualRate: 12.5, referenceDate: null, source: 'fallback' });
  });
});
