import bcrypt from 'bcryptjs';
import * as ledger from '../modules/ledger/ledger.js';
import { pool, withTransaction } from './pool.js';

// Usuários de demonstração (dados fictícios). Senha de todos: Senha123 · senha de transação: 2580
const users = [
  { name: 'Ana Souza', email: 'ana@easybank.dev', role: 'customer', balance: 500_000 },
  { name: 'Bruno Lima', email: 'bruno@easybank.dev', role: 'customer', balance: 250_000 },
  { name: 'Gerente Demo', email: 'gerente@easybank.dev', role: 'manager', balance: 0 },
];

async function seed() {
  const hash = await bcrypt.hash('Senha123', 10);
  const pinHash = await bcrypt.hash('2580', 10);
  for (const u of users) {
    await withTransaction(async (db) => {
      const { rows } = await db.query<{ id: string }>(
        `INSERT INTO users (name, email, password_hash, role, transaction_pin_hash) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name,
           transaction_pin_hash = COALESCE(users.transaction_pin_hash, EXCLUDED.transaction_pin_hash) RETURNING id`,
        [u.name, u.email, hash, u.role, pinHash],
      );
      const { rows: created } = await db.query<{ id: string }>(
        'INSERT INTO accounts (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING RETURNING id',
        [rows[0].id],
      );
      // Saldo inicial entra pelo livro-razão, como qualquer outro dinheiro
      if (created[0] && u.balance > 0) {
        await ledger.creditFrom(db, created[0].id, 'opening', u.balance, 'opening_balance', created[0].id, 'Saldo inicial');
      }
    });
  }

  // Caixinha de exemplo da Ana, criada há 30 dias para já aparecer com rendimento
  await pool.query(
    `INSERT INTO savings_boxes (account_id, name, goal_cents, balance_cents, yield_until, created_at)
     SELECT a.id, 'Reserva de emergência', 1000000, 150000, CURRENT_DATE - 30, now() - interval '30 days'
       FROM accounts a JOIN users u ON u.id = a.user_id
      WHERE u.email = 'ana@easybank.dev'
        AND NOT EXISTS (SELECT 1 FROM savings_boxes b WHERE b.account_id = a.id)`,
  );
  await seedCard();
  console.log(`Seed concluído: ${users.map((u) => u.email).join(', ')} (senha: Senha123)`);
}

// Compras fictícias da Ana: [loja, categoria, valor em centavos, dias atrás]
const PURCHASES: [string, string, number, number][] = [
  ['Mercado Bom Preço', 'Mercado', 28_745, 2],
  ['Padaria Pão Quente', 'Alimentação', 3_480, 3],
  ['Posto Avenida', 'Transporte', 18_000, 5],
  ['Streaming de filmes', 'Assinaturas', 3_990, 6],
  ['Farmácia Saúde+', 'Saúde', 6_712, 9],
  ['Restaurante Sabor da Casa', 'Alimentação', 11_250, 12],
  ['Livraria Página 1', 'Compras', 8_990, 18],
  ['App de transporte', 'Transporte', 2_390, 21],
  ['Mercado Bom Preço', 'Mercado', 34_120, 26],
  ['Academia Forma', 'Saúde', 9_990, 33],
  ['Loja de roupas Estilo', 'Compras', 15_980, 38],
  ['Streaming de músicas', 'Assinaturas', 2_190, 45],
  ['Posto Avenida', 'Transporte', 16_500, 52],
  ['Pizzaria Forno a Lenha', 'Alimentação', 7_800, 58],
];

/** Cartão da Ana com compras dos últimos 2 meses; as faturas que já venceram aparecem pagas. */
async function seedCard() {
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO credit_cards (account_id, last4, limit_cents, max_limit_cents, closing_day, due_day)
     SELECT a.id, '4821', 500000, 800000, 3, 10 FROM accounts a JOIN users u ON u.id = a.user_id
      WHERE u.email = 'ana@easybank.dev'
     ON CONFLICT (account_id) DO NOTHING RETURNING id`,
  );
  const card = rows[0];
  if (!card) return; // seed já rodou antes
  for (const [merchant, category, amount, daysAgo] of PURCHASES) {
    // A compra entra na fatura do mês em que vence; do dia 3 em diante vai para a do mês seguinte
    await pool.query(
      `WITH d AS (SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date - $5::int AS day)
       INSERT INTO card_purchases (card_id, merchant, category, amount_cents, purchased_at, invoice_month)
       SELECT $1, $2, $3, $4, now() - make_interval(days => $5::int),
              (date_trunc('month', day) + CASE WHEN extract(day FROM day) >= 3 THEN interval '1 month' ELSE interval '0' END)::date
         FROM d`,
      [card.id, merchant, category, amount, daysAgo],
    );
  }
  // Notebook em 10x, comprado há 2 meses: as parcelas entram uma em cada fatura
  await pool.query(
    `WITH d AS (SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date - 64 AS day)
     INSERT INTO card_purchases (card_id, merchant, category, amount_cents, purchased_at, invoice_month, installment_number, installments_total)
     SELECT $1, 'Loja Tech Notebook', 'Compras', 34990, now() - interval '64 days',
            (date_trunc('month', day) + CASE WHEN extract(day FROM day) >= 3 THEN interval '1 month' ELSE interval '0' END
              + make_interval(months => n - 1))::date,
            n, 10
       FROM d, generate_series(1, 10) AS n`,
    [card.id],
  );
  await pool.query(
    `INSERT INTO card_payments (card_id, invoice_month, amount_cents, created_at)
     SELECT card_id, invoice_month, SUM(amount_cents), (invoice_month + 9)::timestamptz
       FROM card_purchases
      WHERE card_id = $1 AND invoice_month + 9 < (now() AT TIME ZONE 'America/Sao_Paulo')::date
      GROUP BY card_id, invoice_month`,
    [card.id],
  );
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
