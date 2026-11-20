// Testes de integração usam o DATABASE_URL do ambiente (CI ou .env); só a chave do access token
// é gerada aqui quando falta, porque não existe chave de verdade para o banco de teste.
import 'dotenv/config';
import { generateKeyPairSync } from 'node:crypto';

process.env.JWT_PRIVATE_KEY ??= generateKeyPairSync('ed25519')
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString();
