import 'dotenv/config';
import { createPublicKey, verify, type JsonWebKey } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createSpikeFixture, SPIKE_FIXTURE } from '../../prisma/seed/spike-sync-fixture.js';
import {
  CLOCK,
  FixedClock,
  SystemClock,
  UuidV7Generator,
} from '../../src/platform/clock-and-ids/index.js';
import { loadConfig } from '../../src/platform/config/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';

// Spike do FT-5, Parte 3: o serviço PowerSync confere o JWT da API pelo JWKS.
const NOW = new Date('2026-11-16T20:00:00Z');

const decode = (part: string) =>
  JSON.parse(Buffer.from(part, 'base64url').toString()) as Record<string, unknown>;

describe('spike: token e JWKS do PowerSync (PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    process.env.LOG_LEVEL = 'fatal';
    prisma = new PrismaService(loadConfig(process.env));
    await prisma.onModuleInit();
    await createSpikeFixture(prisma, NOW);

    const { AppModule } = await import('../../src/app.module.js');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CLOCK)
      .useValue(new FixedClock(NOW))
      .compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(new UuidV7Generator(new SystemClock())),
    );
    app.setGlobalPrefix('v1');
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
    await prisma.onModuleDestroy();
  });

  it('publica o JWKS cru, sem o envelope { data }', async () => {
    const res = await http().get('/v1/spike/powersync/jwks').expect(200);
    const body = res.body as { keys: JsonWebKey[] };

    expect(Object.keys(body)).toEqual(['keys']);
    expect(body.keys[0]).toMatchObject({
      kty: 'RSA',
      alg: 'RS256',
      use: 'sig',
      kid: 'spike-powersync-1',
    });
  });

  it('emite um RS256 para o aluno que confere com a chave pública do JWKS', async () => {
    const jwks = (await http().get('/v1/spike/powersync/jwks').expect(200)).body as {
      keys: JsonWebKey[];
    };
    const res = await http()
      .get('/v1/spike/powersync/token')
      .set('X-Student-Id', SPIKE_FIXTURE.studentId)
      .expect(200);
    const { token, expiresAt } = (res.body as { data: { token: string; expiresAt: string } }).data;
    const [header = '', payload = '', signature = ''] = token.split('.');

    expect(decode(header)).toEqual({ alg: 'RS256', typ: 'JWT', kid: 'spike-powersync-1' });
    const iat = NOW.getTime() / 1000;
    expect(decode(payload)).toEqual({
      sub: SPIKE_FIXTURE.studentId,
      aud: 'powersync',
      iat,
      exp: iat + 300,
    });
    expect(expiresAt).toBe('2026-11-16T20:05:00.000Z');

    const publicKey = createPublicKey({ key: jwks.keys[0] as JsonWebKey, format: 'jwk' });
    expect(
      verify(
        'RSA-SHA256',
        Buffer.from(`${header}.${payload}`),
        publicKey,
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(true);
  });

  it('responde 404 para quem não é aluno e 422 sem o cabeçalho', async () => {
    await http()
      .get('/v1/spike/powersync/token')
      .set('X-Student-Id', SPIKE_FIXTURE.trainerId)
      .expect(404);
    await http().get('/v1/spike/powersync/token').expect(422);
  });
});
