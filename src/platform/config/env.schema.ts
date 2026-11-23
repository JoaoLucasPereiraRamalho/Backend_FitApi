import { createPrivateKey } from 'node:crypto';
import { z } from 'zod';

/** PEM em uma linha só (`\n` literal) vira PEM de verdade; só aceita chave privada Ed25519. */
const ed25519PrivateKeyPem = z
  .string()
  .min(1)
  .transform((value) => value.replace(/\\n/g, '\n').trim())
  .refine((pem) => {
    try {
      return createPrivateKey(pem).asymmetricKeyType === 'ed25519';
    } catch {
      return false;
    }
  }, 'precisa ser uma chave privada Ed25519 em PEM (gere com pnpm keys:generate)');

/**
 * Todas as variáveis de ambiente, validadas uma vez no início do processo.
 * Valor ausente ou inválido impede o processo de subir. Variável nova entra aqui
 * junto com o card que passa a usá-la.
 */
/**
 * Chaves de cifragem dos dados de saúde: `id:base64` separadas por vírgula, cada uma com 32 bytes
 * (AES-256). Várias convivem durante a rotação: a ativa cifra, todas decifram.
 */
const fieldKeys = z
  .string()
  .min(1)
  .transform((value, ctx) => {
    const keys = new Map<string, Buffer>();
    for (const entry of value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)) {
      const [id, encoded] = entry.split(':');
      const key = encoded ? Buffer.from(encoded, 'base64') : Buffer.alloc(0);
      if (!id || !/^[a-z0-9]{1,16}$/.test(id) || key.length !== 32 || keys.has(id)) {
        ctx.addIssue({
          code: 'custom',
          message: 'use id:chave em base64 de 32 bytes, sem ids repetidos (pnpm keys:field)',
        });
        return z.NEVER;
      }
      keys.set(id, key);
    }
    return keys;
  });

export const envSchema = z
  .object({
    PROCESS_ROLE: z.enum(['api', 'worker']).default('api'),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    // Proxies na frente da API (Render: 1). O IP do cliente sai do X-Forwarded-For só até aí,
    // para ninguém forjar o cabeçalho e escapar do limite de taxa.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    // Assinatura do access token (EdDSA); a chave pública é derivada desta.
    JWT_PRIVATE_KEY: ed25519PrivateKeyPem,
    JWT_ISSUER: z.string().min(1).default('fittrack-api'),
    JWT_AUDIENCE: z.string().min(1).default('fittrack-clients'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    // Base dos links enviados por e-mail ao treinador (verificação, redefinição de senha).
    WEB_APP_URL: z
      .url({ protocol: /^https?$/ })
      .default('http://localhost:5173')
      .transform((value) => value.replace(/\/+$/, '')),
    // Armazenamento S3-compatível (MinIO local, bucket em homologação). Os bytes nunca passam pela
    // API: o cliente envia e baixa por URL assinada, então o endpoint precisa ser alcançável por ele.
    STORAGE_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
    STORAGE_REGION: z.string().min(1).default('us-east-1'),
    STORAGE_BUCKET: z.string().min(3).max(63),
    STORAGE_ACCESS_KEY_ID: z.string().min(1),
    STORAGE_SECRET_ACCESS_KEY: z.string().min(1),
    // MinIO exige o bucket no caminho (http://host/bucket/chave); no S3 da AWS pode ser false.
    FIELD_ENCRYPTION_KEYS: fieldKeys,
    // Id da chave que cifra os dados novos; precisa estar em FIELD_ENCRYPTION_KEYS.
    FIELD_ENCRYPTION_ACTIVE_KEY: z.string().regex(/^[a-z0-9]{1,16}$/),
    STORAGE_FORCE_PATH_STYLE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
    // Push: 'expo' envia pelo serviço de push do Expo; 'log' só registra (desenvolvimento e testes).
    PUSH_PROVIDER: z.enum(['expo', 'log']).default('log'),
    // Só com a segurança reforçada de push ligada no painel do Expo.
    EXPO_ACCESS_TOKEN: z.string().min(1).optional(),
    // E-mail: 'resend' envia pela API do Resend; 'log' só registra (desenvolvimento e testes).
    MAIL_PROVIDER: z.enum(['resend', 'log']).default('log'),
    RESEND_API_KEY: z.string().min(1).optional(),
    // Remetente verificado no provedor, ex.: FitTrack Pro <nao-responda@fittrack.app>.
    MAIL_FROM: z.string().min(3).optional(),
    // Caixa que recebe o feedback do beta; sem valor, o feedback só fica no banco.
    SUPPORT_EMAIL: z.email().optional(),
  })
  .refine((env) => env.MAIL_PROVIDER !== 'resend' || env.RESEND_API_KEY, {
    message: 'obrigatória com MAIL_PROVIDER=resend',
    path: ['RESEND_API_KEY'],
  })
  .refine((env) => env.MAIL_PROVIDER !== 'resend' || env.MAIL_FROM, {
    message: 'obrigatório com MAIL_PROVIDER=resend',
    path: ['MAIL_FROM'],
  })
  .refine((env) => env.FIELD_ENCRYPTION_KEYS.has(env.FIELD_ENCRYPTION_ACTIVE_KEY), {
    message: 'a chave ativa precisa estar em FIELD_ENCRYPTION_KEYS',
    path: ['FIELD_ENCRYPTION_ACTIVE_KEY'],
  });

export type Env = z.infer<typeof envSchema>;
