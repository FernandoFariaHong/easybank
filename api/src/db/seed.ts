import bcrypt from 'bcryptjs';
import { pool } from './pool.js';

// Usuários de demonstração (dados fictícios). Senha de todos: Senha123
const users = [
  { name: 'Ana Souza', email: 'ana@easybank.dev', role: 'customer', balance: 500_000 },
  { name: 'Bruno Lima', email: 'bruno@easybank.dev', role: 'customer', balance: 250_000 },
  { name: 'Gerente Demo', email: 'gerente@easybank.dev', role: 'manager', balance: 0 },
];

async function seed() {
  const hash = await bcrypt.hash('Senha123', 10);
  for (const u of users) {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
      [u.name, u.email, hash, u.role],
    );
    await pool.query(
      'INSERT INTO accounts (user_id, balance_cents) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING',
      [rows[0].id, u.balance],
    );
  }

  // Caixinha de exemplo da Ana, criada há 30 dias para já aparecer com rendimento
  await pool.query(
    `INSERT INTO savings_boxes (account_id, name, goal_cents, balance_cents, yield_until, created_at)
     SELECT a.id, 'Reserva de emergência', 1000000, 150000, CURRENT_DATE - 30, now() - interval '30 days'
       FROM accounts a JOIN users u ON u.id = a.user_id
      WHERE u.email = 'ana@easybank.dev'
        AND NOT EXISTS (SELECT 1 FROM savings_boxes b WHERE b.account_id = a.id)`,
  );
  console.log(`Seed concluído: ${users.map((u) => u.email).join(', ')} (senha: Senha123)`);
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
