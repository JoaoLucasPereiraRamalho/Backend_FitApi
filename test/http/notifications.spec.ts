import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryNotifications } from '../../src/modules/notifications/__tests__/in-memory-notifications.js';
import { startIdentityApi } from './identity-app.js';

describe('notificações (HTTP)', () => {
  let app: NestFastifyApplication;
  let notifications: InMemoryNotifications;
  let token: string;
  let userId: string;
  const http = () => request(app.getHttpServer());
  const bearer = () => ({ Authorization: `Bearer ${token}` });

  beforeEach(async () => {
    ({ app, notifications } = await startIdentityApi());
    const res = await http()
      .post('/v1/auth/register/student')
      .send({
        name: 'Ana',
        email: 'ana@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        acceptedTerms: true,
      })
      .expect(201);
    userId = res.body.data.userId as string;
    token = (
      await http().post('/v1/auth/login').send({ email: 'ana@exemplo.com', password: 'Senha1234' })
    ).body.data.accessToken as string;
  });

  afterEach(async () => {
    await app?.close();
  });

  it('lista, conta as não lidas e marca todas como lidas', async () => {
    await notifications.repository.createOnce({} as never, {
      id: '00000000-0000-7000-8000-0000000000f1',
      userId,
      type: 'NEW_MESOCYCLE',
      title: 'Novo treino disponível',
      body: null,
      target: { screen: 'WORKOUTS', params: { mesocycleId: 'm1' } },
      createdAt: new Date('2026-11-22T12:00:00Z'),
      sourceEventId: null,
    });

    const list = await http().get('/v1/notifications?unread=true').set(bearer()).expect(200);
    expect(list.body.data[0]).toMatchObject({
      type: 'NEW_MESOCYCLE',
      readAt: null,
      target: { screen: 'WORKOUTS' },
    });
    expect((await http().get('/v1/notifications/unread-count').set(bearer())).body.data).toEqual({
      unread: 1,
    });

    const read = await http()
      .post('/v1/notifications/read')
      .set(bearer())
      .send({ all: true })
      .expect(200);
    expect(read.body.data).toEqual({ marked: 1 });
    expect((await http().get('/v1/notifications/unread-count').set(bearer())).body.data).toEqual({
      unread: 0,
    });
    await http().post('/v1/notifications/read').set(bearer()).send({}).expect(422);
  });
});
