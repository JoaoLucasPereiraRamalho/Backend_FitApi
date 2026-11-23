import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryNotifications } from '../../src/modules/notifications/__tests__/in-memory-notifications.js';
import { FixedClock } from '../../src/platform/clock-and-ids/index.js';
import { startIdentityApi } from './identity-app.js';

describe('GET e PATCH /me', () => {
  let app: NestFastifyApplication;
  let notifications: InMemoryNotifications;
  let trainerToken: string;
  let studentToken: string;
  let studentId: string;
  let trainerId: string;
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data as { accessToken: string; user: { id: string } };

  beforeEach(async () => {
    ({ app, notifications } = await startIdentityApi({
      clock: new FixedClock('2026-11-23T12:00:00Z'),
    }));
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Marina Duarte',
        email: 'marina@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        specialties: ['Hipertrofia'],
        acceptedTerms: true,
      })
      .expect(201);
    const trainer = await login('marina@exemplo.com');
    trainerToken = trainer.accessToken;
    trainerId = trainer.user.id;
    const invite = await http().post('/v1/invites').set(bearer(trainerToken)).send({}).expect(201);
    await http()
      .post('/v1/auth/register/student')
      .send({
        name: 'Ana Souza',
        email: 'ana@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        acceptedTerms: true,
        inviteToken: (invite.body.data.url as string).split('/convite/')[1],
      })
      .expect(201);
    const student = await login('ana@exemplo.com');
    studentToken = student.accessToken;
    studentId = student.user.id;
  });

  afterEach(async () => {
    await app?.close();
  });

  it('aluno vinculado: perfil, treinador do vínculo e notificações não lidas', async () => {
    notifications.rows.push({
      id: '0193a000-0000-7000-8000-000000000001',
      userId: studentId,
      type: 'NEW_MESOCYCLE',
      title: 'Ficha nova',
      body: null,
      target: {},
      createdAt: new Date('2026-11-23T11:00:00Z'),
      readAt: null,
      sourceEventId: null,
      pushedAt: null,
    });

    const res = await http().get('/v1/me').set(bearer(studentToken)).expect(200);

    expect(res.body.data).toEqual({
      id: studentId,
      name: 'Ana Souza',
      email: 'ana@exemplo.com',
      role: 'STUDENT',
      timezone: 'America/Sao_Paulo',
      loadUnit: 'KG',
      studentProfile: { birthDate: null, heightCm: null, goal: null, level: null },
      trainerProfile: null,
      link: {
        status: 'ACTIVE',
        trainer: {
          id: trainerId,
          name: 'Marina Duarte',
          cref: '123456-G/SP',
          specialties: ['Hipertrofia'],
        },
      },
      unreadNotifications: 1,
    });
  });

  it('treinador: perfil profissional com o plano e sem vínculo', async () => {
    const res = await http().get('/v1/me').set(bearer(trainerToken)).expect(200);

    expect(res.body.data).toMatchObject({
      id: trainerId,
      name: 'Marina Duarte',
      role: 'TRAINER',
      studentProfile: null,
      trainerProfile: { cref: '123456-G/SP', specialties: ['Hipertrofia'], plan: 'PRO' },
      link: null,
      unreadNotifications: 0,
    });
  });

  it('PATCH muda só o que veio e devolve o perfil atualizado', async () => {
    const res = await http()
      .patch('/v1/me')
      .set(bearer(studentToken))
      .send({ name: '  Ana Lima ', loadUnit: 'LBS' })
      .expect(200);

    expect(res.body.data).toMatchObject({
      name: 'Ana Lima',
      loadUnit: 'LBS',
      timezone: 'America/Sao_Paulo',
    });
    const again = await http().get('/v1/me').set(bearer(studentToken)).expect(200);
    expect(again.body.data.name).toBe('Ana Lima');
  });

  it('PATCH com fuso inválido ou nome vazio é 422 com o campo', async () => {
    const res = await http()
      .patch('/v1/me')
      .set(bearer(studentToken))
      .send({ name: ' ', timezone: 'Lua/Base' })
      .expect(422);

    const details = res.body.error.details as { field: string }[];
    expect(details.map((detail) => detail.field).sort()).toEqual(['name', 'timezone']);
  });

  it('sem token é 401', async () => {
    await http().get('/v1/me').expect(401);
  });
});
