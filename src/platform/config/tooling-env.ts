import { generateKeyPairSync, randomBytes } from 'node:crypto';

/**
 * Para ferramentas que montam o AppModule sem rodar a API (geração do OpenAPI): preenche só o
 * que falta, com valores que nunca são usados para conectar ou assinar. Chame antes de importar
 * o AppModule, porque o ConfigModule lê o ambiente na importação.
 */
export function fillToolingEnv(): void {
  process.env.DATABASE_URL ??= 'postgresql://openapi:openapi@localhost:5432/openapi';
  process.env.JWT_PRIVATE_KEY ??= generateKeyPairSync('ed25519')
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString();
  process.env.STORAGE_BUCKET ??= 'openapi';
  process.env.STORAGE_ACCESS_KEY_ID ??= 'openapi';
  process.env.STORAGE_SECRET_ACCESS_KEY ??= 'openapi';
  process.env.FIELD_ENCRYPTION_KEYS ??= `openapi:${randomBytes(32).toString('base64')}`;
  process.env.FIELD_ENCRYPTION_ACTIVE_KEY ??= 'openapi';
}
