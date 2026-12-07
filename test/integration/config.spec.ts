import { WsAdapter } from '@nestjs/platform-ws';
import 'dotenv/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { SYSTEM_SETTINGS_SEED } from '../../prisma/seed/system-settings.js';
import { AppModule } from '../../src/app.module.js';
import { SystemClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';

// GET /config contra o PostgreSQL de DATABASE_URL, com o seed aplicado (job de integração do CI).

describe('GET /v1/config (PostgreSQL)', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(new UuidV7Generator(new SystemClock())),
    );
    app.setGlobalPrefix('v1');
    app.useWebSocketAdapter(new WsAdapter(app));
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('devolve os parâmetros públicos do seed', async () => {
    const res = await request(app.getHttpServer()).get('/v1/config').expect(200);

    expect(res.body.data).toEqual({
      weeklyGoalDays: SYSTEM_SETTINGS_SEED.weeklyGoalDays,
      validDayMinCompletedSetsPercent: SYSTEM_SETTINGS_SEED.validDayMinCompletedSetsPercent,
      validDayMinDurationMinutes: SYSTEM_SETTINGS_SEED.validDayMinDurationMinutes,
      sessionEditWindowHours: SYSTEM_SETTINGS_SEED.sessionEditWindowHours,
      inviteExpiresInDays: SYSTEM_SETTINGS_SEED.inviteExpiresInDays,
      minAppVersion: SYSTEM_SETTINGS_SEED.minAppVersion,
      minAppVersionAndroid: SYSTEM_SETTINGS_SEED.minAppVersionAndroid,
      minAppVersionIos: SYSTEM_SETTINGS_SEED.minAppVersionIos,
      appUpdateUrlAndroid: null,
      appUpdateUrlIos: null,
      videoMaxDurationSeconds: 60,
      videoMaxBytes: 104857600,
    });
  });
});
