import { WsAdapter } from '@nestjs/platform-ws';
import 'dotenv/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { SystemClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';

// Cadastro do aluno contra o PostgreSQL de DATABASE_URL (job de integração do CI).

describe('cadastro do aluno (PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  let trainerToken: string;
  const emails: string[] = [];
  const ids = new UuidV7Generator(new SystemClock());
  const http = () => request(app.getHttpServer());
  const newEmail = () => {
    const email = `${ids.next()}@teste.local`;
    emails.push(email);
    return email;
  };
  const studentBody = (email: string) => ({
    name: 'Aluno Teste',
    email,
    password: 'Senha1234',
    birthDate: '1998-04-02',
    timezone: 'America/Sao_Paulo',
    acceptedTerms: true,
  });
  const inviteToken = async () => {
    const res = await http()
      .post('/v1/invites')
      .set('Authorization', `Bearer ${trainerToken}`)
      .send({})
      .expect(201);
    return (res.body.data.url as string).split('/convite/')[1] ?? '';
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
    const login = await http().post('/v1/auth/login').send({ email, password: 'Senha1234' });
    trainerToken = login.body.data.accessToken as string;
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

  it('sem convite grava aluno, perfil e consentimentos, sem vínculo', async () => {
    const res = await http()
      .post('/v1/auth/register/student')
      .send(studentBody(newEmail()))
      .expect(201);

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: res.body.data.userId as string },
      include: { studentProfile: true, consents: true, studentLinks: true },
    });
    expect(user.role).toBe('STUDENT');
    expect(user.studentProfile?.birthDate?.toISOString()).toBe('1998-04-02T00:00:00.000Z');
    expect(user.consents).toHaveLength(2);
    expect(user.studentLinks).toEqual([]);
  });

  it('com convite grava o vínculo ativo e o convite usado na mesma transação', async () => {
    const token = await inviteToken();

    const res = await http()
      .post('/v1/auth/register/student')
      .send({ ...studentBody(newEmail()), inviteToken: token })
      .expect(201);

    const link = await prisma.link.findFirstOrThrow({
      where: { studentId: res.body.data.userId as string },
      include: { invite: true },
    });
    expect(link.status).toBe('ACTIVE');
    expect(link.invite?.status).toBe('USED');
  });

  it('convite já usado recusa o cadastro e não deixa conta criada', async () => {
    const token = await inviteToken();
    await http()
      .post('/v1/auth/register/student')
      .send({ ...studentBody(newEmail()), inviteToken: token })
      .expect(201);
    const email = newEmail();

    await http()
      .post('/v1/auth/register/student')
      .send({ ...studentBody(email), inviteToken: token })
      .expect(409);

    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });
});
