import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().url(),
  TEST_DATABASE_URL: z.string().url().optional(),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET precisa ter pelo menos 32 caracteres'),
  JWT_EXPIRES_IN: z.string().default('1h'),
  ANTIFRAUD_URL: z.string().url().optional().or(z.literal('').transform(() => undefined)),
  RISK_REVIEW_THRESHOLD: z.coerce.number().min(0).max(100).default(70),
  CDI_FALLBACK_RATE: z.coerce.number().positive().default(13.65),
  // Caixa de e-mails simulada (código de redefinição de senha). Em produção real: false.
  DEMO_MAILBOX: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  CORS_ORIGINS: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Variáveis de ambiente inválidas:', z.flattenError(parsed.error).fieldErrors);
  throw new Error('Configuração inválida. Veja api/.env.example');
}

const data = parsed.data;

export const env = {
  ...data,
  // Nos testes usamos sempre o banco separado, para nunca apagar dados de desenvolvimento
  DATABASE_URL: data.NODE_ENV === 'test' && data.TEST_DATABASE_URL ? data.TEST_DATABASE_URL : data.DATABASE_URL,
};
