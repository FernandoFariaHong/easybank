-- Cartão de crédito: um por conta, criado na primeira consulta
CREATE TABLE credit_cards (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  UUID NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  last4       CHAR(4) NOT NULL,
  limit_cents BIGINT NOT NULL CHECK (limit_cents >= 0),
  closing_day SMALLINT NOT NULL CHECK (closing_day BETWEEN 1 AND 27),
  due_day     SMALLINT NOT NULL CHECK (due_day BETWEEN 2 AND 28),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (due_day > closing_day) -- vence no mesmo mês em que fecha
);

-- invoice_month = 1º dia do mês de vencimento da fatura em que a compra entrou
CREATE TABLE card_purchases (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id       UUID NOT NULL REFERENCES credit_cards(id) ON DELETE CASCADE,
  merchant      VARCHAR(60) NOT NULL,
  category      VARCHAR(30) NOT NULL,
  amount_cents  BIGINT NOT NULL CHECK (amount_cents > 0),
  purchased_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  invoice_month DATE NOT NULL
);
CREATE INDEX idx_card_purchases_invoice ON card_purchases (card_id, invoice_month);

CREATE TABLE card_payments (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id       UUID NOT NULL REFERENCES credit_cards(id) ON DELETE CASCADE,
  invoice_month DATE NOT NULL,
  amount_cents  BIGINT NOT NULL CHECK (amount_cents > 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_card_payments_invoice ON card_payments (card_id, invoice_month);

-- Pagamentos que saem da conta sem ir para outro cliente (aparecem no extrato)
CREATE TABLE bill_payments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id   UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind         VARCHAR(20) NOT NULL CHECK (kind IN ('boleto', 'recharge', 'card_invoice')),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  description  VARCHAR(140) NOT NULL,
  reference    VARCHAR(60), -- boleto: código de barras (impede pagar o mesmo boleto duas vezes)
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (account_id, kind, reference)
);
CREATE INDEX idx_bill_payments_account ON bill_payments (account_id, created_at DESC);

-- Chaves Pix aleatórias (a chave e-mail continua sendo o e-mail do titular)
CREATE TABLE pix_keys (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  key        VARCHAR(77) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_pix_keys_account ON pix_keys (account_id);
