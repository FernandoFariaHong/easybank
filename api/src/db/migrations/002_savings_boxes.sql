-- Caixinhas: dinheiro separado do saldo da conta, rendendo 100% do CDI.
CREATE TABLE savings_boxes (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  name          TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  goal_cents    BIGINT CHECK (goal_cents IS NULL OR goal_cents > 0),
  balance_cents BIGINT NOT NULL DEFAULT 0 CHECK (balance_cents >= 0),
  -- Até que dia o rendimento já foi creditado (o rendimento é calculado sob demanda)
  yield_until   DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX savings_boxes_account_idx ON savings_boxes (account_id);

CREATE TABLE savings_movements (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  box_id       UUID NOT NULL REFERENCES savings_boxes(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('deposit', 'withdraw', 'yield')),
  amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX savings_movements_box_idx ON savings_movements (box_id, created_at DESC);
