import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { accountRoutes } from './modules/accounts/accounts.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { managerRoutes } from './modules/manager/manager.routes.js';
import { defaultRiskClient, type RiskClient } from './modules/risk/riskClient.js';
import { bcbCdi, type CdiProvider } from './modules/savings/cdi.js';
import { createSavingsService } from './modules/savings/savings.service.js';
import { savingsRoutes } from './modules/savings/savings.routes.js';
import { createTransferService } from './modules/transfers/transfers.service.js';
import { transferRoutes } from './modules/transfers/transfers.routes.js';

/** Monta o app; antifraude, CDI e "hoje" são injetáveis para os testes não dependerem de rede nem do relógio. */
export function createApp(
  options: { riskClient?: RiskClient; riskThreshold?: number; cdi?: CdiProvider; today?: () => string } = {},
) {
  const transferService = createTransferService(options.riskClient ?? defaultRiskClient, options.riskThreshold);
  const savingsService = createSavingsService(options.cdi ?? bcbCdi(), options.today);

  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '10kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  app.use('/auth', authRoutes);
  app.use('/accounts', accountRoutes);
  app.use('/transfers', transferRoutes(transferService));
  app.use('/savings', savingsRoutes(savingsService));
  app.use('/manager', managerRoutes(transferService));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
