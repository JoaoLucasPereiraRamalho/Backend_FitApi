import { WsAdapter } from '@nestjs/platform-ws';
import 'dotenv/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { CLOCK, SystemClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';
import { MAILER, type MailMessage } from '../../src/platform/mail/index.js';

// Verificação de e-mail e redefinição de senha contra o PostgreSQL de DATABASE_URL (job de
// integração do CI). O vencimento usa um relógio que o teste avança.

describe('links de verificação e redefinição (PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  const sent: MailMessage[] = [];
  const emails: string[] = [];
  const ids = new UuidV7Generator(new SystemClock());
  let offsetMs = 0;
  const clock = { now: () => new Date(Date.parse('2026-11-20T12:00:00Z') + offsetMs) };
  const http = () => request(app.getHttpServer());

  const tokenOf = (template: MailMessage['template']) => {
    const message = [...sent].reverse().find((mail) => mail.template === template);
    return message ? (new URL(message.actionUrl).searchParams.get('token') ?? '') : '';
  };

  async function registered(): Promise<{ email: string; userId: string }> {
    const email = `${ids.next()}@teste.local`;
    emails.push(email);
    const res = await http()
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
    return { email, userId: res.body.data.userId as string };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MAILER)
      .useValue({ send: (message: MailMessage) => Promise.resolve(void sent.push(message)) })
      .overrideProvider(CLOCK)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(new UuidV7Generator(new SystemClock())),
    );
    app.setGlobalPrefix('v1');
    app.useWebSocketAdapter(new WsAdapter(app));
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    prisma = app.get(PrismaService);
  });

  beforeEach(() => {
    offsetMs = 0;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app?.close();
  });

  it('verifica o e-mail uma vez e guarda só o hash do token', async () => {
    const { userId } = await registered();
    const token = tokenOf('email-verification');

    const rows = await prisma.userToken.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).not.toBe(token);

    await http().post('/v1/auth/verify-email').send({ token }).expect(204);
    await http().post('/v1/auth/verify-email').send({ token }).expect(410);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    expect(user.emailVerifiedAt).not.toBeNull();
  });

  it('link de redefinição vencido responde 410', async () => {
    const { email } = await registered();
    await http().post('/v1/auth/forgot-password').send({ email }).expect(204);
    offsetMs = 61 * 60_000;

    await http()
      .post('/v1/auth/reset-password')
      .send({ token: tokenOf('password-reset'), password: 'NovaSenha42' })
      .expect(410);
  });

  it('dois usos simultâneos do mesmo link: só um passa', async () => {
    const { email } = await registered();
    await http().post('/v1/auth/forgot-password').send({ email }).expect(204);
    const token = tokenOf('password-reset');

    const results = await Promise.all([
      http().post('/v1/auth/reset-password').send({ token, password: 'NovaSenha42' }),
      http().post('/v1/auth/reset-password').send({ token, password: 'OutraSenha77' }),
    ]);

    expect(results.map((res) => res.status).sort()).toEqual([204, 410]);
  });

  it('a redefinição revoga todas as sessões abertas do usuário', async () => {
    const { email, userId } = await registered();
    const now = clock.now();
    await prisma.loginSession.createMany({
      data: [1, 2].map(() => ({
        id: ids.next(),
        userId,
        client: 'WEB' as const,
        createdAt: now,
        lastUsedAt: now,
        expiresAt: new Date(now.getTime() + 86_400_000),
      })),
    });
    await http().post('/v1/auth/forgot-password').send({ email }).expect(204);

    await http()
      .post('/v1/auth/reset-password')
      .send({ token: tokenOf('password-reset'), password: 'NovaSenha42' })
      .expect(204);

    const sessions = await prisma.loginSession.findMany({ where: { userId } });
    expect(sessions).toHaveLength(2);
    expect(sessions.every((session) => session.revokedAt !== null)).toBe(true);
    expect(sessions.map((session) => session.revokeReason)).toEqual([
      'PASSWORD_RESET',
      'PASSWORD_RESET',
    ]);
  });
});
