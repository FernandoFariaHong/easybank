import { ApiError } from '../lib/api';

// Mensagens amigáveis por código de erro da API
const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'E-mail ou senha incorretos.',
  EMAIL_IN_USE: 'Este e-mail já está cadastrado.',
  INSUFFICIENT_FUNDS: 'Saldo insuficiente para esta operação.',
  SAME_ACCOUNT: 'Você não pode transferir para a sua própria conta.',
  ACCOUNT_BLOCKED: 'Conta bloqueada. Fale com a central de atendimento.',
  NOT_FOUND: 'Conta de destino não encontrada.',
  NETWORK_ERROR: 'Sem conexão com o servidor. Tente novamente.',
};

export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'VALIDATION_ERROR' && error.details) {
      return Object.values(error.details).flat()[0] ?? 'Dados inválidos.';
    }
    return MESSAGES[error.code] ?? error.message;
  }
  return 'Algo deu errado. Tente novamente.';
}

export function ErrorMessage({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p className="alert alert-error" role="alert">
      {errorText(error)}
    </p>
  );
}
