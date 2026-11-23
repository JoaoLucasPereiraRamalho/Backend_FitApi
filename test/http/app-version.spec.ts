import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { FixedClock } from '../../src/platform/clock-and-ids/index.js';
import { startIdentityApi } from './identity-app.js';

describe('versão mínima do app (HTTP)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;
  let token: string;
  const clock = new FixedClock('2026-11-23T12:00:00Z');
  const http = () => request(app.getHttpServer());
  /** Rota autenticada qualquer, chamada como o app chamaria. */
  const fromApp = (version?: string, platform?: string) => {
    let req = http()
      .get('/v1/me/consents')
      .set('Authorization', `Bearer ${token}`)
      .set('X-Client', 'mobile');
    if (version) req = req.set('X-App-Version', version);
    if (platform) req = req.set('X-Platform', platform);
    return req;
  };

  beforeEach(async () => {
    clock.set(new Date('2026-11-23T12:00:00Z'));
    ({ app, db } = await startIdentityApi({ clock }));
    Object.assign(db.publicSettings, {
      minAppVersion: '1.2.0',
      minAppVersionAndroid: '1.3.0',
      minAppVersionIos: '1.2.0',
      appUpdateUrlAndroid: 'https://expo.dev/accounts/fittrack/builds/android',
    });
    await http()
      .post('/v1/auth/register/student')
      .send({
        name: 'Ana',
        email: 'ana@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        acceptedTerms: true,
      })
      .expect(201);
    token = (
      await http()
        .post('/v1/auth/login')
        .send({ email: 'ana@exemplo.com', password: 'Senha1234' })
        .expect(200)
    ).body.data.accessToken as string;
  });

  afterEach(async () => {
    await app?.close();
  });

  it('abaixo da mínima da plataforma é 426 com a versão e o link', async () => {
    const res = await fromApp('1.2.9', 'ANDROID').expect(426);
    expect(res.body.error).toMatchObject({
      code: 'UPDATE_REQUIRED',
      details: [
        {
          minVersion: '1.3.0',
          updateUrl: 'https://expo.dev/accounts/fittrack/builds/android',
        },
      ],
    });
  });

  it('igual ou acima passa; cada plataforma tem a sua mínima', async () => {
    await fromApp('1.3.0', 'ANDROID').expect(200);
    await fromApp('1.10.0', 'ANDROID').expect(200);
    await fromApp('1.2.0', 'IOS').expect(200);
    const ios = await fromApp('1.1.9', 'IOS').expect(426);
    expect(ios.body.error.details[0]).toEqual({ minVersion: '1.2.0', updateUrl: null });
  });

  it('sem plataforma vale a mínima geral; sem versão ou fora do app não bloqueia', async () => {
    await fromApp('1.1.0').expect(426);
    await fromApp('1.2.0').expect(200);
    await fromApp().expect(200);
    await http()
      .get('/v1/me/consents')
      .set('Authorization', `Bearer ${token}`)
      .set('X-App-Version', '0.1.0')
      .expect(200);
  });

  it('rotas públicas ficam de fora: o app desatualizado consegue ler /config e entrar', async () => {
    await http()
      .get('/v1/config')
      .set('X-Client', 'mobile')
      .set('X-App-Version', '0.1.0')
      .expect(200);
    await http()
      .post('/v1/auth/login')
      .set('X-Client', 'mobile')
      .set('X-App-Version', '0.1.0')
      .send({ email: 'ana@exemplo.com', password: 'Senha1234' })
      .expect(200);
  });

  it('a mínima nova vale em até um minuto, sem deploy', async () => {
    await fromApp('1.3.0', 'ANDROID').expect(200);
    db.publicSettings.minAppVersionAndroid = '2.0.0';
    await fromApp('1.3.0', 'ANDROID').expect(200);
    clock.set(new Date('2026-11-23T12:01:01Z'));
    await fromApp('1.3.0', 'ANDROID').expect(426);
  });
});
