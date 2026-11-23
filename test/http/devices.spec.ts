import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { startIdentityApi } from './identity-app.js';

describe('aparelhos de push (HTTP)', () => {
  let app: NestFastifyApplication;
  const http = () => request(app.getHttpServer());

  beforeEach(async () => {
    ({ app } = await startIdentityApi());
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Treinador',
        email: 't@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
  });

  afterEach(async () => {
    await app?.close();
  });

  it('registra, recusa token inválido e remove; sem login é 401', async () => {
    const login = await http()
      .post('/v1/auth/login')
      .send({ email: 't@exemplo.com', password: 'Senha1234' })
      .expect(200);
    const auth = { Authorization: `Bearer ${login.body.data.accessToken as string}` };
    const body = {
      pushToken: 'ExponentPushToken[aparelho-1]',
      platform: 'ANDROID',
      appVersion: '1.0.0',
    };

    await http().post('/v1/me/devices').send(body).expect(401);
    const invalid = await http()
      .post('/v1/me/devices')
      .set(auth)
      .send({ ...body, pushToken: 'qualquer' })
      .expect(422);
    expect(invalid.body.error.details).toEqual([expect.objectContaining({ field: 'pushToken' })]);

    const created = await http().post('/v1/me/devices').set(auth).send(body).expect(201);
    expect(created.body.data).toMatchObject({ platform: 'ANDROID', appVersion: '1.0.0' });
    await http()
      .delete(`/v1/me/devices/${created.body.data.id as string}`)
      .set(auth)
      .expect(204);
    await http()
      .delete(`/v1/me/devices/${created.body.data.id as string}`)
      .set(auth)
      .expect(404);
  });
});
