import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { lastLinkToken, startIdentityApi } from './identity-app.js';

const account = {
  name: 'João Silva',
  email: 'joao@exemplo.com',
  password: 'Senha1234',
  timezone: 'America/Sao_Paulo',
  cref: '123456-G/SP',
  acceptedTerms: true,
};

describe('verificação de e-mail e redefinição de senha (HTTP)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    ({ app, db } = await startIdentityApi());
    await http().post('/v1/auth/register/trainer').send(account).expect(201);
  });

  afterEach(async () => {
    await app?.close();
  });

  it('verify-email responde 204 e o mesmo link depois responde 410 LINK_TOKEN_INVALID', async () => {
    const token = lastLinkToken(db, 'email-verification');

    await http().post('/v1/auth/verify-email').send({ token }).expect(204);
    const again = await http().post('/v1/auth/verify-email').send({ token }).expect(410);

    expect(again.body.error.code).toBe('LINK_TOKEN_INVALID');
    const login = await http()
      .post('/v1/auth/login')
      .send({ email: account.email, password: account.password })
      .expect(200);
    expect(login.body.data.user.emailVerified).toBe(true);
  });

  it('token desconhecido responde 410 com a mesma mensagem', async () => {
    const res = await http()
      .post('/v1/auth/verify-email')
      .send({ token: 'nao-existe' })
      .expect(410);
    expect(res.body.error.code).toBe('LINK_TOKEN_INVALID');
  });

  it('resend-verification e forgot-password respondem 204 mesmo para e-mail inexistente', async () => {
    const sent = db.sentMail.length;

    await http()
      .post('/v1/auth/resend-verification')
      .send({ email: 'ninguem@exemplo.com' })
      .expect(204);
    await http()
      .post('/v1/auth/forgot-password')
      .send({ email: 'ninguem@exemplo.com' })
      .expect(204);

    expect(db.sentMail).toHaveLength(sent);
  });

  it('reset-password troca a senha (204) e o link não serve de novo (410)', async () => {
    await http().post('/v1/auth/forgot-password').send({ email: 'JOAO@exemplo.com' }).expect(204);
    const token = lastLinkToken(db, 'password-reset');

    await http()
      .post('/v1/auth/reset-password')
      .send({ token, password: 'NovaSenha42' })
      .expect(204);
    await http()
      .post('/v1/auth/reset-password')
      .send({ token, password: 'OutraSenha77' })
      .expect(410);

    await http()
      .post('/v1/auth/login')
      .send({ email: account.email, password: 'Senha1234' })
      .expect(401);
    await http()
      .post('/v1/auth/login')
      .send({ email: account.email, password: 'NovaSenha42' })
      .expect(200);
  });

  it('reset-password com senha fraca responde 422 no campo password', async () => {
    await http().post('/v1/auth/forgot-password').send({ email: account.email }).expect(204);

    const res = await http()
      .post('/v1/auth/reset-password')
      .send({ token: lastLinkToken(db, 'password-reset'), password: 'curta' })
      .expect(422);

    const fields = (res.body.error.details as { field: string }[]).map(({ field }) => field);
    expect(fields).toContain('password');
  });

  it('e-mail com formato inválido responde 422', async () => {
    await http().post('/v1/auth/forgot-password').send({ email: 'não é e-mail' }).expect(422);
  });
});
