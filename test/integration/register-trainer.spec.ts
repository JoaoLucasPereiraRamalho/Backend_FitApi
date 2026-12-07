import { WsAdapter } from '@nestjs/platform-ws';
import 'dotenv/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { SystemClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';

// API inteira contra o PostgreSQL de DATABASE_URL, com migrações e seed aplicados (job de
// integração do CI).

describe('POST /v1/auth/register/trainer (PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  const emails: string[] = [];
  const ids = new UuidV7Generator(new SystemClock());

  const body = () => {
    const email = `${ids.next()}@teste.local`;
    emails.push(email);
    return {
      name: 'Treinador Teste',
      email: email.toUpperCase(),
      password: 'Senha1234',
      timezone: 'America/Sao_Paulo',
      cref: '123456-G/SP',
      specialties: ['Hipertrofia'],
      acceptedTerms: true,
    };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(new UuidV7Generator(new SystemClock())),
    );
    app.setGlobalPrefix('v1');
    app.useWebSocketAdapter(new WsAdapter(app));
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app?.close();
  });

  it('cria usuário, perfil de treinador e consentimentos', async () => {
    const payload = body();

    const res = await request(app.getHttpServer())
      .post('/v1/auth/register/trainer')
      .send(payload)
      .expect(201);

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: res.body.data.userId as string },
      include: { trainerProfile: true, consents: true },
    });
    expect(user.email).toBe(payload.email.toLowerCase());
    expect(user.role).toBe('TRAINER');
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.trainerProfile).toMatchObject({
      cref: '123456-G/SP',
      specialties: ['Hipertrofia'],
    });
    expect(user.consents.map((consent) => consent.type).sort()).toEqual([
      'PRIVACY_POLICY',
      'TERMS_OF_USE',
    ]);
  });

  it('responde 409 EMAIL_ALREADY_EXISTS para e-mail repetido', async () => {
    const payload = body();
    await request(app.getHttpServer()).post('/v1/auth/register/trainer').send(payload).expect(201);

    const res = await request(app.getHttpServer())
      .post('/v1/auth/register/trainer')
      .send({ ...payload, email: payload.email.toLowerCase() })
      .expect(409);

    expect(res.body.error.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('responde 422 e não grava nada com dados inválidos', async () => {
    const payload = { ...body(), password: '123' };

    const res = await request(app.getHttpServer())
      .post('/v1/auth/register/trainer')
      .send(payload)
      .expect(422);

    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(await prisma.user.count({ where: { email: payload.email.toLowerCase() } })).toBe(0);
  });
});
