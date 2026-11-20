import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { startIdentityApi } from './identity-app.js';

const account = {
  name: 'João Silva',
  email: 'joao@exemplo.com',
  password: 'Senha1234',
  timezone: 'America/Sao_Paulo',
  cref: '123456-G/SP',
  acceptedTerms: true,
};

describe('refresh e logout (HTTP)', () => {
  let app: NestFastifyApplication;
  const http = () => request(app.getHttpServer());
  const login = async () =>
    (
      await http()
        .post('/v1/auth/login')
        .set('X-Client', 'mobile')
        .send({ email: account.email, password: account.password })
        .expect(200)
    ).body.data as { accessToken: string; refreshToken: string };

  beforeEach(async () => {
    ({ app } = await startIdentityApi());
    await http().post('/v1/auth/register/trainer').send(account).expect(201);
  });

  afterEach(async () => {
    await app?.close();
  });

  it('POST /auth/refresh devolve o par novo, sem user, e o refresh antigo vira reuso', async () => {
    const first = await login();

    const renewed = await http()
      .post('/v1/auth/refresh')
      .send({ refreshToken: first.refreshToken })
      .expect(200);
    expect(renewed.body).toEqual({
      data: {
        accessToken: expect.any(String),
        expiresIn: 900,
        refreshToken: expect.stringMatching(/^rt_/),
      },
    });

    const reuse = await http()
      .post('/v1/auth/refresh')
      .send({ refreshToken: first.refreshToken })
      .expect(401);
    expect(reuse.body.error.code).toBe('REFRESH_REUSED');
    await http()
      .post('/v1/auth/refresh')
      .send({ refreshToken: renewed.body.data.refreshToken as string })
      .expect(401);
  });

  it('logout exige access token e encerra a sessão (204)', async () => {
    const tokens = await login();

    await http().post('/v1/auth/logout').expect(401);
    await http()
      .post('/v1/auth/logout')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(204);

    const res = await http()
      .post('/v1/auth/refresh')
      .send({ refreshToken: tokens.refreshToken })
      .expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('logout-all encerra as outras sessões também', async () => {
    const phone = await login();
    const other = await login();

    await http()
      .post('/v1/auth/logout-all')
      .set('Authorization', `Bearer ${phone.accessToken}`)
      .expect(204);

    await http().post('/v1/auth/refresh').send({ refreshToken: other.refreshToken }).expect(401);
  });

  it('refresh com corpo inválido responde 422', async () => {
    await http().post('/v1/auth/refresh').send({ refreshToken: 42 }).expect(422);
  });
});
