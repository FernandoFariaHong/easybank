import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { requestContext } from '../lib/context.js';
import { logger } from '../lib/logger.js';

const VALID_ID = /^[A-Za-z0-9-]{8,64}$/;

/** Dá um ID a cada requisição (ou reaproveita o X-Request-Id do cliente) e registra o resultado. */
export const requestContextMiddleware: RequestHandler = (req, res, next) => {
  const incoming = req.header('X-Request-Id');
  const requestId = incoming && VALID_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', requestId);
  const started = process.hrtime.bigint();
  const store = { requestId, ip: req.ip ?? 'desconhecido' };

  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    requestContext.run(store, () => {
      logger.info('request', {
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: res.statusCode,
        ms: Math.round(ms * 10) / 10,
      });
    });
  });
  requestContext.run(store, next);
};
