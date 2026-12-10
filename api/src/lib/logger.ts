import { currentContext } from './context.js';

type Level = 'debug' | 'info' | 'warn' | 'error';
const silent = process.env.NODE_ENV === 'test';

/** Log estruturado em JSON (uma linha por evento), já com o ID da requisição. */
function write(level: Level, message: string, fields: Record<string, unknown> = {}) {
  if (silent && level !== 'error') return;
  const ctx = currentContext();
  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    message,
    requestId: ctx?.requestId,
    userId: ctx?.userId,
    ...fields,
  });
  (level === 'error' ? process.stderr : process.stdout).write(`${line}\n`);
}

export const logger = {
  debug: (m: string, f?: Record<string, unknown>) => write('debug', m, f),
  info: (m: string, f?: Record<string, unknown>) => write('info', m, f),
  warn: (m: string, f?: Record<string, unknown>) => write('warn', m, f),
  error: (m: string, f?: Record<string, unknown>) => write('error', m, f),
};
