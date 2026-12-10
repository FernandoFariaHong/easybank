import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/errors/AppError.js';
import type { Account } from '../../src/modules/accounts/accounts.repository.js';
import { assertCanTransfer, decideStatus } from '../../src/modules/transfers/transfers.rules.js';

const account = (overrides: Partial<Account> = {}): Account => ({
  id: 'a',
  user_id: 'u',
  number: '100001',
  balance_cents: 10_000,
  status: 'active',
  ...overrides,
});

function codeOf(fn: () => void): string | undefined {
  try {
    fn();
  } catch (error) {
    return (error as AppError).code;
  }
  return undefined;
}

describe('decideStatus', () => {
  it('conclui a transferência quando o score fica abaixo do limite', () => {
    expect(decideStatus(69.99, 70)).toBe('completed');
  });

  it('manda para análise quando o score atinge o limite', () => {
    expect(decideStatus(70, 70)).toBe('pending_review');
    expect(decideStatus(100, 70)).toBe('pending_review');
  });
});

describe('assertCanTransfer', () => {
  const from = account({ id: 'from' });
  const to = account({ id: 'to', number: '100002' });

  it('aceita uma transferência válida', () => {
    expect(() => assertCanTransfer(from, to, 10_000)).not.toThrow();
  });

  it('recusa transferir mais do que o saldo', () => {
    expect(codeOf(() => assertCanTransfer(from, to, 10_001))).toBe('INSUFFICIENT_FUNDS');
  });

  it('recusa transferir para a própria conta', () => {
    expect(codeOf(() => assertCanTransfer(from, from, 100))).toBe('SAME_ACCOUNT');
  });

  it('recusa quando a origem ou o destino está bloqueado', () => {
    expect(codeOf(() => assertCanTransfer(account({ id: 'x', status: 'blocked' }), to, 100))).toBe('ACCOUNT_BLOCKED');
    expect(codeOf(() => assertCanTransfer(from, account({ id: 'y', status: 'blocked' }), 100))).toBe(
      'ACCOUNT_BLOCKED',
    );
  });

  it.each([0, -1, 10.5])('recusa valor inválido (%s)', (amount) => {
    expect(codeOf(() => assertCanTransfer(from, to, amount))).toBe('VALIDATION_ERROR');
  });
});
