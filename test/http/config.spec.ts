import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { startIdentityApi } from './identity-app.js';

describe('GET /v1/config (HTTP)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;

  beforeEach(async () => {
    ({ app, db } = await startIdentityApi());
  });

  afterEach(async () => {
    await app?.close();
  });

  it('é público e responde os parâmetros no envelope { data }', async () => {
    const res = await request(app.getHttpServer()).get('/v1/config').expect(200);

    expect(res.body).toEqual({
      data: {
        weeklyGoalDays: 5,
        validDayMinCompletedSetsPercent: 50,
        validDayMinDurationMinutes: 15,
        sessionEditWindowHours: 24,
        inviteExpiresInDays: 7,
        minAppVersion: '1.0.0',
        minAppVersionAndroid: '1.0.0',
        minAppVersionIos: '1.0.0',
        appUpdateUrlAndroid: null,
        appUpdateUrlIos: null,
        videoMaxDurationSeconds: 60,
        videoMaxBytes: 104857600,
      },
    });
  });

  it('parâmetro ausente responde 500 INTERNAL_ERROR sem detalhes', async () => {
    delete db.publicSettings.minAppVersion;

    const res = await request(app.getHttpServer()).get('/v1/config').expect(500);

    expect(res.body.error).toMatchObject({ code: 'INTERNAL_ERROR', message: 'Erro interno.' });
    expect(JSON.stringify(res.body)).not.toContain('minAppVersion');
  });
});
