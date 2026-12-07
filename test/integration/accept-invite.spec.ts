import { WsAdapter } from '@nestjs/platform-ws';
import 'dotenv/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { SystemClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';

// Aceites simultâneos contra o PostgreSQL de DATABASE_URL (job de integração do CI).

describe('aceite de convite com concorrência (PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let trainerToken: string;
  let otherTrainerToken: string;
  const emails: string[] = [];
  const ids = new UuidV7Generator(new SystemClock());
  const http = () => request(app.getHttpServer());

  const newEmail = () => {
    const email = `${ids.next()}@teste.local`;
    emails.push(email);
    return email;
  };
  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' })).body.data
      .accessToken as string;
  const trainer = async () => {
    const email = newEmail();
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
    return login(email);
  };
  const student = async () => {
    const email = newEmail();
    const res = await http()
      .post('/v1/auth/register/student')
      .send({
        name: 'Aluno Teste',
        email,
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        acceptedTerms: true,
      })
      .expect(201);
    return { id: res.body.data.userId as string, token: await login(email) };
  };
  const invite = async (token: string) =>
    (await http().post('/v1/invites').set('Authorization', `Bearer ${token}`).send({}).expect(201))
      .body.data.id as string;
  const accept = (token: string, inviteId: string) =>
    http().post('/v1/invites/accept').set('Authorization', `Bearer ${token}`).send({ inviteId });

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
    trainerToken = await trainer();
    otherTrainerToken = await trainer();
  });

  afterAll(async () => {
    const users = await prisma.user.findMany({
      where: { email: { in: emails } },
      select: { id: true },
    });
    const userIds = users.map((user) => user.id);
    await prisma.link.deleteMany({ where: { studentId: { in: userIds } } });
    await prisma.invite.deleteMany({ where: { trainerId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await app?.close();
  });

  it('dois alunos aceitando o mesmo convite ao mesmo tempo: um vínculo só', async () => {
    const inviteId = await invite(trainerToken);
    const [first, second] = await Promise.all([student(), student()]);

    const results = await Promise.all([
      accept(first.token, inviteId),
      accept(second.token, inviteId),
    ]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(await prisma.link.count({ where: { inviteId } })).toBe(1);
  });

  it('um aluno aceitando dois convites ao mesmo tempo: um vínculo ativo só, o outro convite segue pendente', async () => {
    const [inviteA, inviteB] = await Promise.all([invite(trainerToken), invite(otherTrainerToken)]);
    const { id, token } = await student();

    const results = await Promise.all([accept(token, inviteA), accept(token, inviteB)]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    const conflict = results.find((res) => res.status === 409);
    expect(conflict?.body.error.code).toBe('ALREADY_LINKED');
    expect(await prisma.link.count({ where: { studentId: id, status: 'ACTIVE' } })).toBe(1);
    const statuses = await prisma.invite.findMany({
      where: { id: { in: [inviteA, inviteB] } },
      select: { status: true },
    });
    expect(statuses.map((row) => row.status).sort()).toEqual(['PENDING', 'USED']);
  });
});
