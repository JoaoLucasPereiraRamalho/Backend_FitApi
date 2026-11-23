import { envSchema, type Env } from './env.schema.js';

/** Configuração tipada que os módulos recebem por injeção. Nenhum módulo lê process.env. */
export interface AppConfig {
  processRole: Env['PROCESS_ROLE'];
  nodeEnv: Env['NODE_ENV'];
  port: number;
  trustProxyHops: number;
  logLevel: Env['LOG_LEVEL'];
  databaseUrl: string;
  jwt: {
    privateKeyPem: string;
    issuer: string;
    audience: string;
    accessTokenTtlSeconds: number;
  };
  /** Painel web, sem barra final. */
  webAppUrl: string;
  /** Caixa do suporte (feedback); undefined desliga o aviso por e-mail. */
  supportEmail: string | undefined;
  /** Cifragem de campos sensíveis (dados de saúde). */
  fieldEncryption: {
    activeKeyId: string;
    keys: ReadonlyMap<string, Buffer>;
  };
  storage: {
    endpoint: string | undefined;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
    forcePathStyle: boolean;
  };
  push: {
    provider: Env['PUSH_PROVIDER'];
    expoAccessToken: string | undefined;
  };
  mail: { provider: 'log' } | { provider: 'resend'; resendApiKey: string; from: string };
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export class InvalidConfigError extends Error {
  constructor(issues: string[]) {
    super(`Configuração inválida:\n${issues.map((i) => `  - ${i}`).join('\n')}`);
    this.name = 'InvalidConfigError';
  }
}

export function loadConfig(source: Record<string, string | undefined>): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new InvalidConfigError(
      parsed.error.issues.map((issue) => `${issue.path.join('.') || '(raiz)'}: ${issue.message}`),
    );
  }
  const env = parsed.data;
  return {
    processRole: env.PROCESS_ROLE,
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    trustProxyHops: env.TRUST_PROXY_HOPS,
    logLevel: env.LOG_LEVEL,
    databaseUrl: env.DATABASE_URL,
    jwt: {
      privateKeyPem: env.JWT_PRIVATE_KEY,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      accessTokenTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
    },
    webAppUrl: env.WEB_APP_URL,
    supportEmail: env.SUPPORT_EMAIL,
    fieldEncryption: {
      activeKeyId: env.FIELD_ENCRYPTION_ACTIVE_KEY,
      keys: env.FIELD_ENCRYPTION_KEYS,
    },
    storage: {
      endpoint: env.STORAGE_ENDPOINT,
      region: env.STORAGE_REGION,
      bucket: env.STORAGE_BUCKET,
      accessKeyId: env.STORAGE_ACCESS_KEY_ID,
      secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
      forcePathStyle: env.STORAGE_FORCE_PATH_STYLE,
    },
    push: {
      provider: env.PUSH_PROVIDER,
      expoAccessToken: env.EXPO_ACCESS_TOKEN,
    },
    mail:
      env.MAIL_PROVIDER === 'resend' && env.RESEND_API_KEY && env.MAIL_FROM
        ? { provider: 'resend', resendApiKey: env.RESEND_API_KEY, from: env.MAIL_FROM }
        : { provider: 'log' },
  };
}
