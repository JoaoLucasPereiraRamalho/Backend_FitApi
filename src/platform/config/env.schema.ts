import { z } from 'zod';

/** Variável presente mas vazia no .env (`SENTRY_DSN=`) conta como ausente. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

/**
 * Todas as variáveis de ambiente, validadas uma vez no início do processo.
 * Valor ausente ou inválido impede o processo de subir. Variável nova entra aqui
 * junto com o card que passa a usá-la.
 */
export const envSchema = z.object({
  PROCESS_ROLE: z.enum(['api', 'worker']).default('api'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // Sem DSN, o rastreamento de erros fica desligado (desenvolvimento e testes).
  SENTRY_DSN: optional(z.url({ protocol: /^https?$/ })),
  SENTRY_ENVIRONMENT: optional(z.string().min(1).max(64)),
  ERROR_TRACKING_TEST_ROUTE: z.stringbool().default(false),
});

export type Env = z.infer<typeof envSchema>;
