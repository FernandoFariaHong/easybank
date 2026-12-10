-- =====================================================================
-- Livro-razão de partidas dobradas
-- Todo movimento de dinheiro vira um lançamento (journal) com duas ou mais
-- linhas cuja soma é zero: o que sai de um lado entra no outro.
-- Linhas de conta de cliente usam account_id; o "outro lado" fora do banco
-- (boleto, recarga, cartão, caixinhas...) usa uma conta contábil (book).
-- =====================================================================
CREATE TABLE ledger_journals (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind         VARCHAR(30) NOT NULL,
  reference_id UUID,
  description  VARCHAR(140),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ledger_journals_reference ON ledger_journals (reference_id);

CREATE TABLE ledger_lines (
  id           BIGSERIAL PRIMARY KEY,
  journal_id   UUID NOT NULL REFERENCES ledger_journals(id),
  account_id   UUID REFERENCES accounts(id),
  book         VARCHAR(30),
  amount_cents BIGINT NOT NULL CHECK (amount_cents <> 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((account_id IS NULL) <> (book IS NULL))
);
CREATE INDEX idx_ledger_lines_account ON ledger_lines (account_id, created_at DESC) WHERE account_id IS NOT NULL;
CREATE INDEX idx_ledger_lines_journal ON ledger_lines (journal_id);

-- Saldo de abertura: o que as contas já tinham antes do livro-razão existir
WITH opening AS (
  INSERT INTO ledger_journals (kind, reference_id, description)
  SELECT 'opening_balance', a.id, 'Saldo de abertura' FROM accounts a WHERE a.balance_cents > 0
  RETURNING id, reference_id
)
INSERT INTO ledger_lines (journal_id, account_id, book, amount_cents)
SELECT o.id, a.id, NULL, a.balance_cents FROM opening o JOIN accounts a ON a.id = o.reference_id
UNION ALL
SELECT o.id, NULL, 'opening', -a.balance_cents FROM opening o JOIN accounts a ON a.id = o.reference_id;

-- Cada lançamento precisa fechar em zero (checado no COMMIT)
CREATE FUNCTION ledger_check_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT SUM(amount_cents) FROM ledger_lines WHERE journal_id = NEW.journal_id) <> 0 THEN
    RAISE EXCEPTION 'Lançamento % não fecha em zero', NEW.journal_id;
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ledger_balanced AFTER INSERT ON ledger_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_check_balanced();

-- O saldo da conta é consequência do livro-razão: só muda quando entra uma linha
CREATE FUNCTION ledger_apply_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.account_id IS NOT NULL THEN
    PERFORM set_config('easybank.ledger_writer', 'on', true);
    UPDATE accounts SET balance_cents = balance_cents + NEW.amount_cents WHERE id = NEW.account_id;
    PERFORM set_config('easybank.ledger_writer', 'off', true);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_apply AFTER INSERT ON ledger_lines FOR EACH ROW EXECUTE FUNCTION ledger_apply_line();

CREATE FUNCTION accounts_guard_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('easybank.ledger_writer', true) IS DISTINCT FROM 'on'
     AND (TG_OP = 'INSERT' AND NEW.balance_cents <> 0
          OR TG_OP = 'UPDATE' AND NEW.balance_cents IS DISTINCT FROM OLD.balance_cents) THEN
    RAISE EXCEPTION 'O saldo só muda por lançamento no livro-razão';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accounts_balance_guard BEFORE INSERT OR UPDATE ON accounts
  FOR EACH ROW EXECUTE FUNCTION accounts_guard_balance();

-- Tabelas só de inclusão: nada é alterado nem apagado
CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A tabela % só aceita inclusões', TG_TABLE_NAME;
END $$;
CREATE TRIGGER ledger_lines_append_only BEFORE UPDATE OR DELETE ON ledger_lines
  FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER ledger_journals_append_only BEFORE UPDATE OR DELETE ON ledger_journals
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- =====================================================================
-- Auditoria: quem fez o quê, quando e de onde
-- Sem chave estrangeira de propósito: o registro sobrevive ao usuário.
-- =====================================================================
CREATE TABLE audit_log (
  id          BIGSERIAL PRIMARY KEY,
  actor_id    UUID,
  actor_role  VARCHAR(20),
  action      VARCHAR(40) NOT NULL,
  target_type VARCHAR(30),
  target_id   TEXT,
  metadata    JSONB NOT NULL DEFAULT '{}',
  ip          VARCHAR(64),
  request_id  VARCHAR(64),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_log_created ON audit_log (created_at DESC);
CREATE INDEX idx_audit_log_actor ON audit_log (actor_id, created_at DESC);
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- =====================================================================
-- Segurança do acesso
-- =====================================================================
ALTER TABLE users
  ADD COLUMN failed_logins        SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN locked_until         TIMESTAMPTZ,
  ADD COLUMN transaction_pin_hash VARCHAR(100),
  ADD COLUMN pin_failures         SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN pin_locked_until     TIMESTAMPTZ,
  -- muda ao trocar a senha: derruba as sessões abertas
  ADD COLUMN token_version        INTEGER NOT NULL DEFAULT 0;

CREATE TABLE password_resets (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  VARCHAR(100) NOT NULL,
  attempts   SMALLINT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_password_resets_user ON password_resets (user_id, created_at DESC);

-- Caixa de e-mails simulada (o projeto não envia e-mail de verdade)
CREATE TABLE outbox_emails (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  to_email   VARCHAR(160) NOT NULL,
  subject    VARCHAR(120) NOT NULL,
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_outbox_emails_to ON outbox_emails (to_email, created_at DESC);

-- Limites de Pix por período, como exige o Banco Central (diurno 6h–20h, noturno 20h–6h)
ALTER TABLE accounts
  ADD COLUMN pix_day_limit_cents   BIGINT NOT NULL DEFAULT 500000 CHECK (pix_day_limit_cents BETWEEN 0 AND 5000000),
  ADD COLUMN pix_night_limit_cents BIGINT NOT NULL DEFAULT 100000 CHECK (pix_night_limit_cents BETWEEN 0 AND 1000000);

-- =====================================================================
-- Recursos do app
-- =====================================================================
CREATE TABLE notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       VARCHAR(30) NOT NULL,
  title      VARCHAR(80) NOT NULL,
  body       VARCHAR(200) NOT NULL,
  link       VARCHAR(80),
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_user ON notifications (user_id, created_at DESC);

CREATE TABLE pix_favorites (
  account_id        UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  target_account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, target_account_id),
  CHECK (account_id <> target_account_id)
);

ALTER TABLE credit_cards
  ADD COLUMN blocked             BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN max_limit_cents     BIGINT,
  ADD COLUMN virtual_last4       CHAR(4),
  ADD COLUMN virtual_expiry      CHAR(5),
  ADD COLUMN virtual_created_at  TIMESTAMPTZ;
UPDATE credit_cards SET max_limit_cents = limit_cents;
ALTER TABLE credit_cards ALTER COLUMN max_limit_cents SET NOT NULL;
ALTER TABLE credit_cards ADD CHECK (limit_cents <= max_limit_cents);

ALTER TABLE card_purchases
  ADD COLUMN installment_number SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN installments_total SMALLINT NOT NULL DEFAULT 1,
  ADD CHECK (installment_number BETWEEN 1 AND installments_total AND installments_total <= 24);

-- Pix e boletos agendados (opcionalmente todo mês)
CREATE TABLE scheduled_payments (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id   UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind         VARCHAR(20) NOT NULL CHECK (kind IN ('pix', 'transfer', 'boleto')),
  target       VARCHAR(80) NOT NULL, -- chave Pix, número da conta ou código do boleto
  target_name  VARCHAR(120),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  description  VARCHAR(140),
  run_on       DATE NOT NULL,
  monthly      BOOLEAN NOT NULL DEFAULT false,
  status       VARCHAR(20) NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'done', 'failed', 'canceled')),
  last_error   VARCHAR(140),
  executed_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_scheduled_due ON scheduled_payments (run_on) WHERE status = 'scheduled';
CREATE INDEX idx_scheduled_account ON scheduled_payments (account_id, run_on);
