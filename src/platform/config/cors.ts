import type { AppConfig } from './app-config.js';

/** Cabeçalhos que os clientes mandam; o preflight do navegador recusa qualquer outro. */
const ALLOWED_HEADERS = [
  'Accept',
  'Accept-Language',
  'Authorization',
  'Content-Type',
  'Idempotency-Key',
  'X-App-Version',
  'X-Client',
  'X-CSRF-Protection',
  'X-Request-Id',
];

/**
 * Só o painel web chama a API do navegador, com o cookie do refresh (credentials). O app
 * mobile não passa por CORS. X-Request-Id exposto para a web mostrar e reportar o mesmo id.
 */
export function corsOptions(config: AppConfig) {
  return {
    origin: [new URL(config.webAppUrl).origin],
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ALLOWED_HEADERS,
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
    maxAge: 600,
  };
}
