// Variáveis de ambiente dos testes, aplicadas antes de qualquer import (vitest setupFiles).
// Valores reais nunca entram aqui.
import { generateKeyPairSync } from 'node:crypto';

// Chave de assinatura descartável, nova a cada execução dos testes.
const { privateKey } = generateKeyPairSync('ed25519');

Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: 'fatal',
  DATABASE_URL: 'postgresql://fittrack:fittrack@localhost:5432/fittrack_test',
  WEB_APP_URL: 'http://painel.teste',
  STORAGE_ENDPOINT: 'http://armazenamento.teste',
  STORAGE_BUCKET: 'fittrack-teste',
  PUSH_PROVIDER: 'log',
  MAIL_PROVIDER: 'log',
  SUPPORT_EMAIL: 'suporte@fittrack.teste',
  STORAGE_ACCESS_KEY_ID: 'teste',
  STORAGE_SECRET_ACCESS_KEY: 'teste-segredo',
  FIELD_ENCRYPTION_KEYS: 'k1:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
  FIELD_ENCRYPTION_ACTIVE_KEY: 'k1',
  JWT_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
});
