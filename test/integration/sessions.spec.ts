import { WsAdapter } from '@nestjs/platform-ws';
import 'dotenv/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { SystemClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';

// Rotação e reuso de refresh contra o PostgreSQL de DATABASE_URL (job de integração do CI).

describe('refresh com rotação (PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  const emails: string[] = [];
  const ids = new UuidV7Generator(new SystemClock());
  const http = () => request(app.getHttpServer());

  async function loggedIn(): Promise<{ userId: string; refreshToken: string }> {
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
    const res = await http()
      .post('/v1/auth/login')
      .send({ email, password: 'Senha1234' })
      .expect(200);
    return {
      userId: res.body.data.user.id as string,
      refreshToken: res.body.data.refreshToken as string,
    };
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

  it('reuso de refresh derruba a família e fica gravado mesmo com o 401', async () => {
    const { userId, refreshToken } = await loggedIn();
    await http().post('/v1/auth/refresh').send({ refreshToken }).expect(200);

    const reuse = await http().post('/v1/auth/refresh').send({ refreshToken }).expect(401);

    expect(reuse.body.error.code).toBe('REFRESH_REUSED');
    const [session] = await prisma.loginSession.findMany({ where: { userId } });
    expect(session?.revokeReason).toBe('REUSE');
    expect(await prisma.refreshToken.count({ where: { sessionId: session?.id } })).toBe(2);
  });

  it('duas renovações simultâneas com o mesmo refresh: uma passa, a outra é reuso', async () => {
    const { refreshToken } = await loggedIn();

    const results = await Promise.all([
      http().post('/v1/auth/refresh').send({ refreshToken }),
      http().post('/v1/auth/refresh').send({ refreshToken }),
    ]);

    expect(results.map((res) => res.status).sort()).toEqual([200, 401]);
  });
});
