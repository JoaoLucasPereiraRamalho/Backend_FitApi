import { generateKeyPairSync } from 'node:crypto';
import { InvalidConfigError, loadConfig } from '../app-config.js';

const ed25519Pem = generateKeyPairSync('ed25519')
  .privateKey.export({ type: 'pkcs8', format: 'pem' })
  .toString();

const validEnv = {
  DATABASE_URL: 'postgresql://fittrack:fittrack@localhost:5432/fittrack',
  JWT_PRIVATE_KEY: ed25519Pem,
  STORAGE_BUCKET: 'fittrack',
  STORAGE_ACCESS_KEY_ID: 'chave',
  STORAGE_SECRET_ACCESS_KEY: 'segredo',
  FIELD_ENCRYPTION_KEYS: 'k1:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
  FIELD_ENCRYPTION_ACTIVE_KEY: 'k1',
};

describe('loadConfig', () => {
  it('aplica valores padrão e monta a configuração tipada', () => {
    expect(loadConfig(validEnv)).toEqual({
      processRole: 'api',
      nodeEnv: 'development',
      port: 3000,
      trustProxyHops: 0,
      logLevel: 'info',
      databaseUrl: validEnv.DATABASE_URL,
      jwt: {
        privateKeyPem: ed25519Pem.trim(),
        issuer: 'fittrack-api',
        audience: 'fittrack-clients',
        accessTokenTtlSeconds: 900,
      },
      webAppUrl: 'http://localhost:5173',
      fieldEncryption: {
        activeKeyId: 'k1',
        keys: new Map([['k1', Buffer.from(validEnv.FIELD_ENCRYPTION_KEYS.slice(3), 'base64')]]),
      },
      storage: {
        endpoint: undefined,
        region: 'us-east-1',
        bucket: 'fittrack',
        accessKeyId: 'chave',
        secretAccessKey: 'segredo',
        forcePathStyle: true,
      },
      push: { provider: 'log', expoAccessToken: undefined },
      mail: { provider: 'log' },
    });
  });

  it('e-mail: resend exige chave e remetente', () => {
    expect(
      loadConfig({
        ...validEnv,
        MAIL_PROVIDER: 'resend',
        RESEND_API_KEY: 're_x',
        MAIL_FROM: 'FitTrack <a@b.teste>',
      }).mail,
    ).toEqual({ provider: 'resend', resendApiKey: 're_x', from: 'FitTrack <a@b.teste>' });
    expect(() => loadConfig({ ...validEnv, MAIL_PROVIDER: 'resend' })).toThrow(
      /RESEND_API_KEY[\s\S]*MAIL_FROM/,
    );
  });

  it('push: expo com token de acesso opcional; provedor desconhecido é recusado', () => {
    expect(
      loadConfig({ ...validEnv, PUSH_PROVIDER: 'expo', EXPO_ACCESS_TOKEN: 'tok' }).push,
    ).toEqual({ provider: 'expo', expoAccessToken: 'tok' });
    expect(() => loadConfig({ ...validEnv, PUSH_PROVIDER: 'fcm' })).toThrow(/PUSH_PROVIDER/);
  });

  it('valida as chaves de cifragem: 32 bytes, ids únicos e a ativa entre elas', () => {
    expect(() => loadConfig({ ...validEnv, FIELD_ENCRYPTION_KEYS: 'k1:curta' })).toThrow(
      /FIELD_ENCRYPTION_KEYS/,
    );
    expect(() => loadConfig({ ...validEnv, FIELD_ENCRYPTION_ACTIVE_KEY: 'k2' })).toThrow(
      /FIELD_ENCRYPTION_ACTIVE_KEY/,
    );
    const rotated = loadConfig({
      ...validEnv,
      FIELD_ENCRYPTION_KEYS: `${validEnv.FIELD_ENCRYPTION_KEYS},k2:${Buffer.alloc(32, 7).toString('base64')}`,
      FIELD_ENCRYPTION_ACTIVE_KEY: 'k2',
    });
    expect([...rotated.fieldEncryption.keys.keys()]).toEqual(['k1', 'k2']);
  });

  it('exige o bucket e as credenciais do armazenamento', () => {
    const { STORAGE_BUCKET: _bucket, ...withoutBucket } = validEnv;
    expect(() => loadConfig(withoutBucket)).toThrow(/STORAGE_BUCKET/);
    expect(
      loadConfig({ ...validEnv, STORAGE_FORCE_PATH_STYLE: 'false' }).storage.forcePathStyle,
    ).toBe(false);
  });

  it('aceita a chave em uma linha só, com \\n literal', () => {
    const oneLine = ed25519Pem.trim().replace(/\n/g, '\\n');
    expect(loadConfig({ ...validEnv, JWT_PRIVATE_KEY: oneLine }).jwt.privateKeyPem).toBe(
      ed25519Pem.trim(),
    );
  });

  it('recusa chave que não seja privada Ed25519', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString();
    expect(() => loadConfig({ ...validEnv, JWT_PRIVATE_KEY: rsa })).toThrow(/JWT_PRIVATE_KEY/);
    expect(() => loadConfig({ ...validEnv, JWT_PRIVATE_KEY: 'segredo' })).toThrow(
      /JWT_PRIVATE_KEY/,
    );
    expect(() => loadConfig({ DATABASE_URL: validEnv.DATABASE_URL })).toThrow(/JWT_PRIVATE_KEY/);
  });

  it('tira a barra final da URL do painel e recusa URL que não seja http(s)', () => {
    expect(loadConfig({ ...validEnv, WEB_APP_URL: 'https://painel.fittrack.app/' }).webAppUrl).toBe(
      'https://painel.fittrack.app',
    );
    expect(() => loadConfig({ ...validEnv, WEB_APP_URL: 'ftp://x' })).toThrow(/WEB_APP_URL/);
  });

  it('converte a porta vinda como texto', () => {
    expect(loadConfig({ ...validEnv, PORT: '8080' }).port).toBe(8080);
  });

  it('recusa variável ausente, citando o nome', () => {
    expect(() => loadConfig({})).toThrow(InvalidConfigError);
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it('recusa porta fora da faixa e ambiente desconhecido', () => {
    expect(() => loadConfig({ ...validEnv, PORT: '70000' })).toThrow(/PORT/);
    expect(() => loadConfig({ ...validEnv, PORT: 'abc' })).toThrow(/PORT/);
    expect(() => loadConfig({ ...validEnv, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });

  it('recusa DATABASE_URL que não seja PostgreSQL', () => {
    expect(() => loadConfig({ DATABASE_URL: 'mysql://localhost/db' })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ DATABASE_URL: 'não é url' })).toThrow(/DATABASE_URL/);
  });

  it('lista todos os problemas de uma vez', () => {
    expect(() => loadConfig({ PORT: '0' })).toThrow(
      /PORT[\s\S]*DATABASE_URL|DATABASE_URL[\s\S]*PORT/,
    );
  });
});
