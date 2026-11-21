// Testes de integração usam o DATABASE_URL do ambiente (CI ou .env); só a chave do access token
// é gerada aqui quando falta, porque não existe chave de verdade para o banco de teste.
import 'dotenv/config';
import { generateKeyPairSync } from 'node:crypto';

process.env.JWT_PRIVATE_KEY ??= generateKeyPairSync('ed25519')
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString();

// MinIO do docker-compose (ou do job de integração do CI).
process.env.STORAGE_ENDPOINT ??= 'http://localhost:9000';
process.env.STORAGE_BUCKET ??= 'fittrack-test';
process.env.STORAGE_ACCESS_KEY_ID ??= 'fittrack';
process.env.STORAGE_SECRET_ACCESS_KEY ??= 'fittrack-secret';

// Chave descartável dos testes de integração (dados de saúde cifrados).
process.env.FIELD_ENCRYPTION_KEYS ??= 'k1:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';
process.env.FIELD_ENCRYPTION_ACTIVE_KEY ??= 'k1';
