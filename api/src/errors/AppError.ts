/** Erro de negócio com status HTTP e código estável para o front-end tratar. */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const Errors = {
  validation: (details: unknown) => new AppError(400, 'VALIDATION_ERROR', 'Dados inválidos', details),
  unauthorized: (message = 'Não autenticado') => new AppError(401, 'UNAUTHORIZED', message),
  invalidCredentials: () => new AppError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha incorretos'),
  forbidden: () => new AppError(403, 'FORBIDDEN', 'Acesso negado'),
  notFound: (what: string) => new AppError(404, 'NOT_FOUND', `${what} não encontrado(a)`),
  emailInUse: () => new AppError(409, 'EMAIL_IN_USE', 'E-mail já cadastrado'),
  insufficientFunds: () => new AppError(422, 'INSUFFICIENT_FUNDS', 'Saldo insuficiente'),
  sameAccount: () => new AppError(422, 'SAME_ACCOUNT', 'Não é possível transferir para a própria conta'),
  accountBlocked: () => new AppError(422, 'ACCOUNT_BLOCKED', 'Conta bloqueada'),
  limitExceeded: (period: 'day' | 'night', leftCents: number) =>
    new AppError(
      422,
      'LIMIT_EXCEEDED',
      `Valor acima do seu limite ${period === 'day' ? 'diurno (6h às 20h)' : 'noturno (20h às 6h)'}. Disponível agora: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(leftCents / 100)}.`,
      { period, leftCents },
    ),
  notPendingReview: () => new AppError(409, 'NOT_PENDING_REVIEW', 'Transação não está em análise'),
};
