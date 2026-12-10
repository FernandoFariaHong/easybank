import { AsyncLocalStorage } from 'node:async_hooks';

/** Dados da requisição atual, acessíveis em qualquer camada sem passar `req` adiante. */
export interface RequestContext {
  requestId: string;
  ip: string;
  userId?: string;
  role?: string;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function currentContext(): RequestContext | undefined {
  return requestContext.getStore();
}
