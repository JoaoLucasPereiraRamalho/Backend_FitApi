import { WsAdapter } from '@nestjs/platform-ws';
import 'dotenv/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { LinkingQueries } from '../../src/modules/linking/index.js';
import { SystemClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';

// Regra de propriedade A/B e encerramento do vínculo contra o PostgreSQL (CI).

describe('propriedade do aluno (PostgreSQL)', () => {
  let app: NestFastifyApplication;
  let prisma: PrismaService;
  const emails: string[] = [];
  const ids = new UuidV7Generator(new SystemClock());
  const http = () => request(app.getHttpServer());
  const newEmail = () => {
    const email = `${ids.next()}@teste.local`;
    emails.push(email);
    return email;
  };
  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' })).body.data as {
      accessToken: string;
      user: { id: string };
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

  it('treinador A vê o aluno, treinador B recebe 404; ao encerrar, o histórico fica', async () => {
    const trainer = async () => {
      const email = newEmail();
      await http()
        .post('/v1/auth/register/trainer')
        .send({
          name: 'Treinador',
          email,
          password: 'Senha1234',
          timezone: 'America/Sao_Paulo',
          cref: '123456-G/SP',
          acceptedTerms: true,
        })
        .expect(201);
      return login(email);
    };
    const [a, b] = [await trainer(), await trainer()];
    const invite = await http()
      .post('/v1/invites')
      .set('Authorization', `Bearer ${a.accessToken}`)
      .send({})
      .expect(201);
    const student = await http()
      .post('/v1/auth/register/student')
      .send({
        name: 'Aluno',
        email: newEmail(),
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        acceptedTerms: true,
        inviteToken: (invite.body.data.url as string).split('/convite/')[1],
      })
      .expect(201);
    const studentId = student.body.data.userId as string;
    const linking = app.get(LinkingQueries);

    await expect(linking.isTrainerOf(a.user.id, studentId)).resolves.toBe(true);
    await expect(linking.assertTrainerOwnsStudent(b.user.id, studentId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await http()
      .delete(`/v1/students/${studentId}/link`)
      .set('Authorization', `Bearer ${b.accessToken}`)
      .expect(404);

    await http()
      .delete(`/v1/students/${studentId}/link`)
      .set('Authorization', `Bearer ${a.accessToken}`)
      .expect(204);

    const [link] = await prisma.link.findMany({ where: { studentId } });
    expect(link).toMatchObject({ status: 'ENDED', endedBy: 'TRAINER' });
    expect(link?.endedAt).not.toBeNull();
    await expect(linking.isTrainerOf(a.user.id, studentId)).resolves.toBe(false);
  });
});
