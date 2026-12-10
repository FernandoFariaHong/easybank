CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          VARCHAR(120) NOT NULL,
  email         VARCHAR(160) NOT NULL UNIQUE,
  password_hash VARCHAR(100) NOT NULL,
  role          VARCHAR(20)  NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'manager')),
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE SEQUENCE account_number_seq START 100001;

CREATE TABLE accounts (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  number        VARCHAR(12) NOT NULL UNIQUE DEFAULT nextval('account_number_seq')::text,
  balance_cents BIGINT NOT NULL DEFAULT 0 CHECK (balance_cents >= 0), -- última barreira contra saldo negativo
  status        VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE transactions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_account_id UUID NOT NULL REFERENCES accounts(id),
  to_account_id   UUID NOT NULL REFERENCES accounts(id),
  amount_cents    BIGINT NOT NULL CHECK (amount_cents > 0),
  description     VARCHAR(140),
  type            VARCHAR(20) NOT NULL DEFAULT 'transfer' CHECK (type IN ('transfer', 'pix')),
  status          VARCHAR(20) NOT NULL CHECK (status IN ('completed', 'pending_review', 'rejected')),
  risk_score      NUMERIC(5, 2),
  risk_reasons    TEXT[] NOT NULL DEFAULT '{}',
  idempotency_key VARCHAR(80),
  reviewed_by     UUID REFERENCES users(id),
  reviewed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_account_id <> to_account_id),
  UNIQUE (from_account_id, idempotency_key)
);

CREATE INDEX idx_transactions_from ON transactions (from_account_id, created_at DESC);
CREATE INDEX idx_transactions_to ON transactions (to_account_id, created_at DESC);
CREATE INDEX idx_transactions_status ON transactions (status) WHERE status = 'pending_review';
