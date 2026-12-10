import { createApp } from './app.js';
import { env } from './config/env.js';
import { pool } from './db/pool.js';
import { logger } from './lib/logger.js';
import type { Scheduler } from './modules/scheduled/scheduled.js';

const app = createApp();
const server = app.listen(env.PORT, () => {
  logger.info('server_started', { url: `http://localhost:${env.PORT}`, docs: `http://localhost:${env.PORT}/docs` });
});

// Pagamentos agendados: confere a cada minuto se há algo para executar
const scheduler = app.locals.scheduler as Scheduler;
const timer = setInterval(() => {
  scheduler
    .runDue()
    .then((r) => r.executed + r.failed > 0 && logger.info('scheduled_run', r))
    .catch((error) => logger.error('scheduled_run_failed', { error: String(error) }));
}, 60_000);

// Encerramento limpo (Ctrl+C ou docker stop)
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    clearInterval(timer);
    server.close(() => void pool.end());
  });
}
