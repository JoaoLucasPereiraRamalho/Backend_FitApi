import { WsAdapter } from '@nestjs/platform-ws';
import 'dotenv/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { SystemClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';

// Login contra o PostgreSQL de DATABASE_URL, com migrações e seed aplicados (job de
// integração do CI). O desbloqueio por tempo está nos testes do AuthService, com relógio fixo.

describe('POST /v1/auth/login (PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  const emails: string[] = [];
  const ids = new UuidV7Generator(new SystemClock());
  const http = () => request(app.getHttpServer());

  async function registeredEmail(): Promise<string> {
    const email = `${ids.next()}@teste.local`;
    emails.push(email);
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Treinador Teste',
        email,
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    return email;
  }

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

  it('entra com a senha certa', async () => {
    const email = await registeredEmail();
    const res = await http().post('/v1/auth/login').send({ email, password: 'Senha1234' });
    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe(email);
  });

  it('responde 401 para senha errada e e-mail inexistente', async () => {
    const email = await registeredEmail();
    await http().post('/v1/auth/login').send({ email, password: 'SenhaErrada1' }).expect(401);
    await http()
      .post('/v1/auth/login')
      .send({ email: `nao-existe-${email}`, password: 'Senha1234' })
      .expect(401);
  });

  it('bloqueia após 5 falhas, mesmo com tentativas simultâneas, e grava lockedUntil', async () => {
    const email = await registeredEmail();

    const attempts = await Promise.all(
      Array.from({ length: 5 }, () =>
        http().post('/v1/auth/login').send({ email, password: 'SenhaErrada1' }),
      ),
    );

    expect(attempts.map((res) => res.status).sort()).toEqual([401, 401, 401, 401, 423]);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.lockedUntil).not.toBeNull();
    expect(user.failedLoginCount).toBe(0);
    await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(423);
  });
});
