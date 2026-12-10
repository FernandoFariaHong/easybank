import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { pool } from './db/pool.js';
import { docsHtml, openApiSpec } from './docs/openapi.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { noLimit, rateLimit } from './middlewares/rateLimit.js';
import { requestContextMiddleware } from './middlewares/requestContext.js';
import { accountRoutes } from './modules/accounts/accounts.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { cardRoutes } from './modules/card/card.routes.js';
import { createCardService } from './modules/card/card.service.js';
import { managerRoutes } from './modules/manager/manager.routes.js';
import { notificationRoutes } from './modules/notifications/notifications.js';
import { paymentRoutes } from './modules/payments/payments.routes.js';
import { createPaymentsService } from './modules/payments/payments.service.js';
import { pixRoutes } from './modules/pix/pix.routes.js';
import { defaultRiskClient, type RiskClient } from './modules/risk/riskClient.js';
import { bcbCdi, type CdiProvider } from './modules/savings/cdi.js';
import { savingsRoutes } from './modules/savings/savings.routes.js';
import { createSavingsService } from './modules/savings/savings.service.js';
import { createScheduler, scheduledRoutes } from './modules/scheduled/scheduled.js';
import { createTransferService } from './modules/transfers/transfers.service.js';
import { transferRoutes } from './modules/transfers/transfers.routes.js';

export interface AppOptions {
  riskClient?: RiskClient;
  riskThreshold?: number;
  cdi?: CdiProvider;
  /** "Hoje" no fuso de São Paulo ('YYYY-MM-DD') */
  today?: () => string;
  /** Relógio usado nos limites de Pix diurno/noturno */
  now?: () => Date;
  /** Limite de requisições por IP/usuário (desligado por padrão nos testes) */
  rateLimits?: boolean;
}

/** Monta o app; antifraude, CDI, data e relógio são injetáveis para os testes não dependerem de rede nem do relógio. */
export function createApp(options: AppOptions = {}) {
  const transferService = createTransferService(options.riskClient ?? defaultRiskClient, options.riskThreshold, options.now);
  const savingsService = createSavingsService(options.cdi ?? bcbCdi(), options.today);
  const cardService = createCardService(options.today);
  const paymentsService = createPaymentsService(options.today);
  const scheduler = createScheduler(transferService, paymentsService, options.today);

  const limited = options.rateLimits ?? env.NODE_ENV !== 'test';
  const byIp = (req: express.Request) => req.ip ?? 'ip';
  const limits = {
    login: limited ? rateLimit({ windowMs: 15 * 60_000, max: 20, key: (r) => `login:${byIp(r)}` }) : noLimit,
    register: limited ? rateLimit({ windowMs: 60 * 60_000, max: 10, key: (r) => `register:${byIp(r)}` }) : noLimit,
    forgot: limited ? rateLimit({ windowMs: 15 * 60_000, max: 10, key: (r) => `forgot:${byIp(r)}` }) : noLimit,
    money: limited ? rateLimit({ windowMs: 60_000, max: 30, key: (r) => `money:${r.user?.id ?? byIp(r)}` }) : noLimit,
  };

  const app = express();
  app.disable('x-powered-by');
  // Atrás de um proxy (Render, Fly, nginx) o IP real vem no X-Forwarded-For
  app.set('trust proxy', 1);
  app.use(requestContextMiddleware);
  app.get('/docs', (_req, res) => {
    // A página da documentação carrega o Swagger UI de uma CDN, então tem uma política própria
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' 'unsafe-inline' https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com; img-src 'self' data: https:",
    );
    res.type('html').send(docsHtml);
  });
  app.use(helmet());
  app.use(cors(env.CORS_ORIGINS ? { origin: env.CORS_ORIGINS.split(',').map((o) => o.trim()) } : undefined));
  app.use(express.json({ limit: '10kb' }));

  app.get('/health', async (_req, res) => {
    // Confere também o banco: um app que não alcança o banco não está saudável
    const started = Date.now();
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'ok', databaseMs: Date.now() - started, uptimeSeconds: Math.round(process.uptime()) });
  });
  app.get('/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/auth', authRoutes(limits));
  app.use('/accounts', accountRoutes);
  app.use('/transfers', transferRoutes(transferService, limits.money));
  app.use('/savings', savingsRoutes(savingsService));
  app.use('/card', limits.money, cardRoutes(cardService));
  app.use('/payments', limits.money, paymentRoutes(paymentsService));
  app.use('/pix', pixRoutes());
  app.use('/scheduled', scheduledRoutes(scheduler));
  app.use('/notifications', notificationRoutes());
  app.use('/manager', managerRoutes(transferService, scheduler));

  app.use(notFoundHandler);
  app.use(errorHandler);
  app.locals.scheduler = scheduler;
  return app;
}
