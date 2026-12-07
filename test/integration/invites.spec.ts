import { WsAdapter } from '@nestjs/platform-ws';
import 'dotenv/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { CLOCK, SystemClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';

// Convites contra o PostgreSQL de DATABASE_URL, com seed (inviteExpiresInDays) aplicado. O
// relógio avança para testar a expiração.

describe('convites (PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let token: string;
  let trainerId: string;
  const emails: string[] = [];
  const ids = new UuidV7Generator(new SystemClock());
  let offsetMs = 0;
  let trainerEmail = '';
  /** Token novo no relógio atual (o de 15 minutos vence quando o teste avança dias). */
  const freshToken = async () =>
    (await http().post('/v1/auth/login').send({ email: trainerEmail, password: 'Senha1234' })).body
      .data.accessToken as string;
  const clock = { now: () => new Date(Date.parse('2026-11-20T12:00:00Z') + offsetMs) };
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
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

    const email = `${ids.next()}@teste.local`;
    emails.push(email);
    trainerEmail = email;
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
    const login = await http().post('/v1/auth/login').send({ email, password: 'Senha1234' });
    token = login.body.data.accessToken as string;
    trainerId = login.body.data.user.id as string;
  });

  beforeEach(() => {
    offsetMs = 0;
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app?.close();
  });

  it('cria com validade do seed, guarda só o hash e expira depois do prazo', async () => {
    const created = await http()
      .post('/v1/invites')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(201);
    const row = await prisma.invite.findUniqueOrThrow({
      where: { id: created.body.data.id as string },
    });
    const linkToken = (created.body.data.url as string).split('/convite/')[1] ?? '';

    expect(row.trainerId).toBe(trainerId);
    expect(row.tokenHash).not.toBe(linkToken);
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBe(7 * 86_400_000);

    offsetMs = 7 * 86_400_000;
    const list = await http()
      .get('/v1/invites?status=EXPIRED')
      .set('Authorization', `Bearer ${await freshToken()}`)
      .expect(200);
    expect((list.body.data as { id: string }[]).map((invite) => invite.id)).toContain(row.id);
  });

  it('revoga e grava REVOKED com a data', async () => {
    const created = await http()
      .post('/v1/invites')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(201);

    await http()
      .delete(`/v1/invites/${created.body.data.id as string}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);

    const row = await prisma.invite.findUniqueOrThrow({
      where: { id: created.body.data.id as string },
    });
    expect(row.status).toBe('REVOKED');
    expect(row.revokedAt).not.toBeNull();
  });

  it('a consulta pública acha o convite pelo token e pelo código, e recusa o vencido', async () => {
    const created = await http()
      .post('/v1/invites')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(201);
    const linkToken = (created.body.data.url as string).split('/convite/')[1] ?? '';

    const byToken = await http().get(`/v1/invites/resolve?token=${linkToken}`).expect(200);
    await http()
      .get(`/v1/invites/resolve?code=${created.body.data.code as string}`)
      .expect(200);
    expect(byToken.body.data.trainer.name).toBe('Treinador Teste');

    offsetMs = 7 * 86_400_000;
    const expired = await http().get(`/v1/invites/resolve?token=${linkToken}`).expect(410);
    expect(expired.body.error.code).toBe('INVITE_EXPIRED');
  });
});
