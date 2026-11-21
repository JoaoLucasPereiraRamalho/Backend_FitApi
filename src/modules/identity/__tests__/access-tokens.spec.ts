import { createHmac, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { SignJWT } from 'jose';
import { SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import { loadConfig, type AppConfig } from '../../../platform/config/index.js';
import { AccessTokens } from '../access-tokens.js';
import { SteppingClock } from './in-memory-identity.js';

const config: AppConfig = loadConfig({
  DATABASE_URL: 'postgresql://localhost/fittrack_test',
  STORAGE_BUCKET: 'fittrack-teste',
  STORAGE_ACCESS_KEY_ID: 'teste',
  STORAGE_SECRET_ACCESS_KEY: 'teste-segredo',
  FIELD_ENCRYPTION_KEYS: 'k1:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
  FIELD_ENCRYPTION_ACTIVE_KEY: 'k1',
  JWT_PRIVATE_KEY: generateKeyPairSync('ed25519')
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString(),
});
const user = {
  id: '0193a1b2-0000-7000-8000-000000000001',
  role: 'TRAINER' as const,
  sessionId: '0193a1b2-0000-7000-8000-0000000000aa',
};

function setup(overrides: Partial<AppConfig['jwt']> = {}) {
  const clock = new SteppingClock('2026-11-20T12:00:00Z');
  const tokens = new AccessTokens(
    { ...config, jwt: { ...config.jwt, ...overrides } },
    clock,
    new SequentialIdGenerator(['jti-1', 'jti-2', 'jti-3']),
  );
  return { clock, tokens };
}

const b64url = (value: object | string) =>
  Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

/** Claims válidos para o relógio do teste, para montar tokens adulterados à mão. */
const validClaims = {
  iss: config.jwt.issuer,
  aud: config.jwt.audience,
  sub: user.id,
  role: user.role,
  sid: user.sessionId,
  iat: Date.parse('2026-11-20T12:00:00Z') / 1000,
  exp: Date.parse('2026-11-20T12:15:00Z') / 1000,
  jti: 'forjado',
};

describe('AccessTokens', () => {
  it('assina com EdDSA e devolve o usuário na validação', async () => {
    const { tokens } = setup();

    const { token, expiresIn } = await tokens.sign(user);

    expect(expiresIn).toBe(900);
    const [header, payload] = token.split('.');
    expect(JSON.parse(Buffer.from(header ?? '', 'base64url').toString())).toEqual({
      alg: 'EdDSA',
      typ: 'JWT',
    });
    expect(JSON.parse(Buffer.from(payload ?? '', 'base64url').toString())).toEqual({
      ...validClaims,
      jti: 'jti-1',
    });
    await expect(tokens.verify(token)).resolves.toEqual(user);
  });

  it('token vencido responde TOKEN_EXPIRED, para o cliente renovar', async () => {
    const { tokens, clock } = setup();
    const { token } = await tokens.sign(user);
    clock.advanceMinutes(14);
    await expect(tokens.verify(token)).resolves.toEqual(user);

    clock.advanceMinutes(1);

    await expect(tokens.verify(token)).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
      httpStatus: 401,
    });
  });

  it('recusa alg: none, mesmo com claims válidos', async () => {
    const { tokens } = setup();
    const unsigned = `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url(validClaims)}.`;

    await expect(tokens.verify(unsigned)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('recusa troca de algoritmo: HS256 assinado com a chave pública como segredo', async () => {
    const { tokens } = setup();
    const publicPem = createPublicKey(config.jwt.privateKeyPem)
      .export({ type: 'spki', format: 'pem' })
      .toString();
    const unsignedPart = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(validClaims)}`;
    const signature = createHmac('sha256', publicPem).update(unsignedPart).digest('base64url');

    await expect(tokens.verify(`${unsignedPart}.${signature}`)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it('recusa assinatura de outra chave Ed25519', async () => {
    const { tokens } = setup();
    const otherKey = generateKeyPairSync('ed25519').privateKey;
    const forged = await new SignJWT({ role: user.role, sid: user.sessionId })
      .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
      .setIssuer(validClaims.iss)
      .setAudience(validClaims.aud)
      .setSubject(user.id)
      .setIssuedAt(validClaims.iat)
      .setExpirationTime(validClaims.exp)
      .setJti('x')
      .sign(otherKey);

    await expect(tokens.verify(forged)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('recusa aud ou iss de outro sistema, mesmo assinado com a nossa chave', async () => {
    const { tokens } = setup();
    const otherAudience = setup({ audience: 'outro-sistema' }).tokens;
    const otherIssuer = setup({ issuer: 'outro-emissor' }).tokens;

    const wrongAud = (await otherAudience.sign(user)).token;
    const wrongIss = (await otherIssuer.sign(user)).token;

    await expect(tokens.verify(wrongAud)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(tokens.verify(wrongIss)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('recusa token sem jti, sem sessão ou com papel desconhecido, e texto que não é JWT', async () => {
    const { tokens } = setup();
    const { privateKeyPem } = config.jwt;
    const key = (await import('node:crypto')).createPrivateKey(privateKeyPem);
    const base = () =>
      new SignJWT({ role: user.role, sid: user.sessionId })
        .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
        .setIssuer(validClaims.iss)
        .setAudience(validClaims.aud)
        .setSubject(user.id)
        .setIssuedAt(validClaims.iat)
        .setExpirationTime(validClaims.exp);

    const withoutJti = await base().sign(key);
    const adminRole = await new SignJWT({ role: 'ADMIN', sid: user.sessionId })
      .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
      .setIssuer(validClaims.iss)
      .setAudience(validClaims.aud)
      .setSubject(user.id)
      .setIssuedAt(validClaims.iat)
      .setExpirationTime(validClaims.exp)
      .setJti('x')
      .sign(key);

    await expect(tokens.verify(withoutJti)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(tokens.verify(adminRole)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(tokens.verify('nao.e.jwt')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });

    const withoutSession = await new SignJWT({ role: user.role })
      .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
      .setIssuer(validClaims.iss)
      .setAudience(validClaims.aud)
      .setSubject(user.id)
      .setIssuedAt(validClaims.iat)
      .setExpirationTime(validClaims.exp)
      .setJti('x')
      .sign(key);
    await expect(tokens.verify(withoutSession)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
