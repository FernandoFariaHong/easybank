/**
 * Documentação OpenAPI 3.1 da API, servida em /openapi.json e navegável em /docs (Swagger UI).
 * Valores sempre em centavos inteiros (amountCents: 1050 = R$ 10,50).
 */
type Op = {
  summary: string;
  tag: string;
  auth?: 'customer' | 'manager' | 'any';
  pin?: boolean;
  body?: Record<string, unknown>;
  query?: string[];
  params?: string[];
  ok?: number;
  errors?: string[];
};

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

function op(o: Op) {
  const parameters = [
    ...(o.params ?? []).map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } })),
    ...(o.query ?? []).map((name) => ({ name, in: 'query', required: false, schema: { type: 'string' } })),
    ...(o.pin
      ? [{ name: 'X-Transaction-Pin', in: 'header', required: true, description: 'Senha de transação (4 números)', schema: { type: 'string', pattern: '^\\d{4}$' } }]
      : []),
  ];
  const responses: Record<string, unknown> = { [String(o.ok ?? 200)]: { description: 'Sucesso' } };
  for (const e of o.errors ?? []) responses[e.split(' ')[0]] = { description: e, content: { 'application/json': { schema: ref('Error') } } };
  if (o.auth) responses['401'] = { description: 'Sem token, token vencido ou sessão encerrada', content: { 'application/json': { schema: ref('Error') } } };
  return {
    tags: [o.tag],
    summary: o.summary,
    ...(o.auth ? { security: [{ bearer: [] }] } : {}),
    ...(parameters.length ? { parameters } : {}),
    ...(o.body ? { requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: o.body } } } } } : {}),
    responses,
  };
}

const money = { type: 'integer', description: 'Centavos', example: 2500 };
const str = { type: 'string' };

export const openApiSpec = {
  openapi: '3.1.0',
  info: {
    title: 'EasyBank API',
    version: '1.0.0',
    description:
      'API do banco digital de demonstração EasyBank. Dinheiro em centavos inteiros; todo movimento passa por um livro-razão de partidas dobradas. ' +
      'Operações que movem dinheiro exigem o cabeçalho X-Transaction-Pin. Erros seguem o formato { error: { code, message, details } }.',
  },
  servers: [{ url: './' }], // relativo: funciona na raiz e atrás do proxy em /api
  tags: [
    { name: 'Acesso', description: 'Cadastro, login, senha e perfil' },
    { name: 'Conta', description: 'Saldo e extrato' },
    { name: 'Pix e transferências' },
    { name: 'Pagamentos', description: 'Boleto e recarga' },
    { name: 'Cartão de crédito' },
    { name: 'Caixinhas' },
    { name: 'Agendamentos' },
    { name: 'Notificações' },
    { name: 'Gerente' },
    { name: 'Sistema' },
  ],
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Error: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: { code: { type: 'string', example: 'INSUFFICIENT_FUNDS' }, message: str, details: {} },
          },
        },
      },
    },
  },
  paths: {
    '/health': { get: op({ tag: 'Sistema', summary: 'Saúde da API e do banco de dados' }) },
    '/auth/register': {
      post: op({
        tag: 'Acesso',
        summary: 'Abre conta (crédito de boas-vindas de R$ 1.000)',
        body: { name: str, email: str, password: str, transactionPin: { type: 'string', example: '2580' } },
        ok: 201,
        errors: ['409 EMAIL_IN_USE', '422 PIN_WEAK', '429 TOO_MANY_REQUESTS'],
      }),
    },
    '/auth/login': {
      post: op({
        tag: 'Acesso',
        summary: 'Entra e recebe um JWT. 5 senhas erradas bloqueiam por 15 minutos.',
        body: { email: str, password: str },
        errors: ['401 INVALID_CREDENTIALS', '423 LOGIN_LOCKED', '429 TOO_MANY_REQUESTS'],
      }),
    },
    '/auth/refresh': { post: op({ tag: 'Acesso', summary: 'Renova o token enquanto o cliente usa o app', auth: 'any' }) },
    '/auth/forgot-password': {
      post: op({ tag: 'Acesso', summary: 'Envia código de 6 números (resposta igual exista o e-mail ou não)', body: { email: str }, ok: 202 }),
    },
    '/auth/reset-password': {
      post: op({ tag: 'Acesso', summary: 'Redefine a senha com o código e encerra as outras sessões', body: { email: str, code: str, password: str }, ok: 204, errors: ['422 INVALID_RESET_CODE'] }),
    },
    '/auth/demo-mailbox': { get: op({ tag: 'Acesso', summary: 'Caixa de e-mails simulada (somente demonstração)', query: ['email'] }) },
    '/auth/me': {
      get: op({ tag: 'Acesso', summary: 'Perfil, dados da conta e limites', auth: 'any' }),
      patch: op({ tag: 'Acesso', summary: 'Altera o nome', auth: 'any', body: { name: str } }),
    },
    '/auth/password': {
      post: op({ tag: 'Acesso', summary: 'Troca a senha (derruba as outras sessões)', auth: 'any', body: { currentPassword: str, newPassword: str }, errors: ['422 WRONG_PASSWORD'] }),
    },
    '/auth/pin': {
      put: op({ tag: 'Acesso', summary: 'Cria ou troca a senha de transação', auth: 'any', body: { password: str, pin: str }, ok: 204, errors: ['422 WRONG_PASSWORD', '422 PIN_WEAK'] }),
    },
    '/accounts/me': { get: op({ tag: 'Conta', summary: 'Saldo e número da conta', auth: 'any' }) },
    '/accounts/me/statement': {
      get: op({
        tag: 'Conta',
        summary: 'Extrato (vem do livro-razão) com filtros',
        auth: 'any',
        query: ['limit', 'offset', 'from', 'to', 'direction', 'type', 'q'],
      }),
    },
    '/accounts/me/statement/{id}': { get: op({ tag: 'Conta', summary: 'Detalhe e comprovante de um lançamento', auth: 'any', params: ['id'] }) },
    '/transfers': {
      post: op({
        tag: 'Pix e transferências',
        summary: 'Envia Pix (pixKey) ou transferência (toAccountNumber). Aceita Idempotency-Key.',
        auth: 'customer',
        pin: true,
        body: { amountCents: money, pixKey: str, toAccountNumber: str, description: str },
        ok: 201,
        errors: ['422 INSUFFICIENT_FUNDS', '422 LIMIT_EXCEEDED', '401 PIN_INVALID', '423 PIN_LOCKED', '428 PIN_NOT_SET'],
      }),
    },
    '/pix/keys': {
      get: op({ tag: 'Pix e transferências', summary: 'Minhas chaves Pix', auth: 'customer' }),
      post: op({ tag: 'Pix e transferências', summary: 'Cria chave aleatória (até 5)', auth: 'customer', ok: 201, errors: ['422 TOO_MANY_PIX_KEYS'] }),
    },
    '/pix/keys/{id}': { delete: op({ tag: 'Pix e transferências', summary: 'Apaga chave aleatória', auth: 'customer', params: ['id'], ok: 204 }) },
    '/pix/contacts': { get: op({ tag: 'Pix e transferências', summary: 'Favoritos e contatos recentes', auth: 'customer' }) },
    '/pix/favorites/{number}': {
      put: op({ tag: 'Pix e transferências', summary: 'Marca contato como favorito', auth: 'customer', params: ['number'], ok: 204 }),
      delete: op({ tag: 'Pix e transferências', summary: 'Desmarca favorito', auth: 'customer', params: ['number'], ok: 204 }),
    },
    '/pix/limits': {
      get: op({ tag: 'Pix e transferências', summary: 'Limites diurno (6h–20h) e noturno (20h–6h)', auth: 'customer' }),
      patch: op({ tag: 'Pix e transferências', summary: 'Ajusta limites (aumentar pede a senha de transação)', auth: 'customer', body: { dayCents: money, nightCents: money } }),
    },
    '/payments/boleto/example': { get: op({ tag: 'Pagamentos', summary: 'Gera um boleto de demonstração válido', auth: 'customer' }) },
    '/payments/boleto/preview': { post: op({ tag: 'Pagamentos', summary: 'Lê o boleto antes de pagar', auth: 'customer', body: { code: str }, errors: ['422 INVALID_BOLETO'] }) },
    '/payments/boleto': {
      post: op({ tag: 'Pagamentos', summary: 'Paga boleto', auth: 'customer', pin: true, body: { code: str, description: str }, ok: 201, errors: ['409 BOLETO_ALREADY_PAID', '422 BOLETO_OVERDUE'] }),
    },
    '/payments/recharge/options': { get: op({ tag: 'Pagamentos', summary: 'Operadoras e valores de recarga', auth: 'customer' }) },
    '/payments/recharge': {
      post: op({ tag: 'Pagamentos', summary: 'Recarga de celular', auth: 'customer', pin: true, body: { operator: str, phone: str, amountCents: money }, ok: 201 }),
    },
    '/card': {
      get: op({ tag: 'Cartão de crédito', summary: 'Limite, faturas e cartão virtual', auth: 'customer' }),
      patch: op({ tag: 'Cartão de crédito', summary: 'Bloqueia/desbloqueia ou ajusta o limite', auth: 'customer', body: { blocked: { type: 'boolean' }, limitCents: money }, errors: ['422 LIMIT_OUT_OF_RANGE'] }),
    },
    '/card/virtual': {
      post: op({ tag: 'Cartão de crédito', summary: 'Gera cartão virtual (número completo só nesta resposta)', auth: 'customer', pin: true, ok: 201, errors: ['422 CARD_BLOCKED'] }),
    },
    '/card/invoices/{month}': { get: op({ tag: 'Cartão de crédito', summary: 'Fatura com compras e parcelas', auth: 'customer', params: ['month'] }) },
    '/card/invoices/{month}/pay': {
      post: op({ tag: 'Cartão de crédito', summary: 'Paga a fatura (total ou parte) com o saldo', auth: 'customer', pin: true, params: ['month'], body: { amountCents: money }, errors: ['409 INVOICE_ALREADY_PAID', '422 AMOUNT_ABOVE_INVOICE'] }),
    },
    '/card/invoices/{month}/installments': {
      get: op({ tag: 'Cartão de crédito', summary: 'Opções de parcelamento da fatura (2,99% a.m.)', auth: 'customer', params: ['month'], errors: ['422 INVOICE_NOT_CLOSED'] }),
      post: op({ tag: 'Cartão de crédito', summary: 'Parcela a fatura fechada', auth: 'customer', pin: true, params: ['month'], body: { count: { type: 'integer', example: 6 } } }),
    },
    '/savings': {
      get: op({ tag: 'Caixinhas', summary: 'Caixinhas com rendimento de 100% do CDI', auth: 'customer' }),
      post: op({ tag: 'Caixinhas', summary: 'Cria caixinha', auth: 'customer', body: { name: str, goalCents: money }, ok: 201 }),
    },
    '/savings/{id}/deposit': { post: op({ tag: 'Caixinhas', summary: 'Guarda dinheiro', auth: 'customer', params: ['id'], body: { amountCents: money } }) },
    '/savings/{id}/withdraw': { post: op({ tag: 'Caixinhas', summary: 'Resgata', auth: 'customer', params: ['id'], body: { amountCents: money } }) },
    '/scheduled': {
      get: op({ tag: 'Agendamentos', summary: 'Pagamentos agendados', auth: 'customer' }),
      post: op({
        tag: 'Agendamentos',
        summary: 'Agenda Pix, transferência (pode repetir todo mês) ou boleto',
        auth: 'customer',
        pin: true,
        body: { kind: { type: 'string', enum: ['pix', 'transfer', 'boleto'] }, pixKey: str, toAccountNumber: str, code: str, amountCents: money, runOn: { type: 'string', example: '2027-01-15' }, monthly: { type: 'boolean' } },
        ok: 201,
        errors: ['422 INVALID_SCHEDULE_DATE', '422 SCHEDULE_AFTER_DUE'],
      }),
    },
    '/scheduled/{id}': { delete: op({ tag: 'Agendamentos', summary: 'Cancela agendamento', auth: 'customer', params: ['id'], ok: 204 }) },
    '/notifications': { get: op({ tag: 'Notificações', summary: 'Últimas 30 notificações', auth: 'any' }) },
    '/notifications/read': { post: op({ tag: 'Notificações', summary: 'Marca como lidas (todas, ou só os ids enviados)', auth: 'any', body: { ids: { type: 'array', items: str } }, ok: 204 }) },
    '/manager/overview': { get: op({ tag: 'Gerente', summary: 'Números do banco', auth: 'manager' }) },
    '/manager/customers': { get: op({ tag: 'Gerente', summary: 'Clientes', auth: 'manager' }) },
    '/manager/customers/{id}': { get: op({ tag: 'Gerente', summary: 'Ficha do cliente', auth: 'manager', params: ['id'] }) },
    '/manager/transactions': { get: op({ tag: 'Gerente', summary: 'Transações (filtro por status)', auth: 'manager', query: ['status', 'limit'] }) },
    '/manager/transactions/{id}/approve': { post: op({ tag: 'Gerente', summary: 'Aprova transferência em análise', auth: 'manager', params: ['id'] }) },
    '/manager/transactions/{id}/reject': { post: op({ tag: 'Gerente', summary: 'Rejeita e devolve o valor', auth: 'manager', params: ['id'] }) },
    '/manager/accounts/{id}/status': { patch: op({ tag: 'Gerente', summary: 'Bloqueia ou desbloqueia conta', auth: 'manager', params: ['id'], body: { status: str } }) },
    '/manager/audit': { get: op({ tag: 'Gerente', summary: 'Trilha de auditoria', auth: 'manager', query: ['action', 'limit'] }) },
    '/manager/ledger/check': { get: op({ tag: 'Gerente', summary: 'Conciliação: saldos x livro-razão', auth: 'manager' }) },
    '/manager/scheduled/run': { post: op({ tag: 'Gerente', summary: 'Executa agora os agendamentos vencidos', auth: 'manager' }) },
  },
};

export const docsHtml = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>EasyBank API · Documentação</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="docs"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js" crossorigin></script>
  <script>
    window.ui = SwaggerUIBundle({ url: 'openapi.json', dom_id: '#docs', persistAuthorization: true });
  </script>
</body>
</html>`;
