import { ApiError } from '../lib/api';

// Mensagens amigáveis por código de erro da API
const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'E-mail ou senha incorretos.',
  EMAIL_IN_USE: 'Este e-mail já está cadastrado.',
  INSUFFICIENT_FUNDS: 'Saldo insuficiente para esta operação.',
  SAME_ACCOUNT: 'Você não pode transferir para a sua própria conta.',
  ACCOUNT_BLOCKED: 'Conta bloqueada. Fale com a central de atendimento.',
  NOT_FOUND: 'Conta de destino não encontrada.',
  INVALID_BOLETO: 'Código do boleto inválido. Confira os 47 números.',
  BOLETO_OVERDUE: 'Boleto vencido. Peça um novo ao emissor.',
  BOLETO_ALREADY_PAID: 'Este boleto já foi pago.',
  BOLETO_WITHOUT_AMOUNT: 'Este boleto não tem valor definido.',
  INVOICE_ALREADY_PAID: 'Esta fatura já está paga.',
  AMOUNT_ABOVE_INVOICE: 'O valor é maior do que falta pagar da fatura.',
  TOO_MANY_PIX_KEYS: 'Você já tem 5 chaves aleatórias. Apague uma para criar outra.',
  PIN_INVALID: 'Senha de transação incorreta.',
  PIN_LOCKED: 'Senha de transação bloqueada por 30 minutos depois de 3 erros.',
  PIN_REQUIRED: 'Digite sua senha de transação de 4 números.',
  PIN_WEAK: 'Escolha uma senha de transação menos óbvia (evite 1234, 0000, 1111...).',
  WRONG_PASSWORD: 'Senha de acesso incorreta.',
  INVALID_RESET_CODE: 'Código inválido ou expirado. Peça um novo.',
  TOO_MANY_REQUESTS: 'Muitas tentativas seguidas. Espere um pouco e tente de novo.',
  CARD_BLOCKED: 'Cartão bloqueado. Desbloqueie para continuar.',
  INVOICE_NOT_CLOSED: 'Só dá para parcelar uma fatura fechada.',
  NETWORK_ERROR: 'Sem conexão com o servidor. Tente novamente.',
};

export function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'VALIDATION_ERROR' && error.details) {
      return String(Object.values(error.details).flat()[0] ?? 'Dados inválidos.');
    }
    return MESSAGES[error.code] ?? error.message;
  }
  if (error instanceof Error && error.message && error.message !== 'invalid-amount') return error.message;
  if (error instanceof Error && error.message === 'invalid-amount') return 'Informe um valor válido, por exemplo 150,00.';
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
