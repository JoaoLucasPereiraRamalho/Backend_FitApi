import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { startIdentityApi } from './identity-app.js';

const MESSAGE = '00000000-0000-7000-aa00-000000000001';

describe('chat (HTTP)', () => {
  let app: NestFastifyApplication;
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data.accessToken as string;
  let trainer: string;
  let other: string;
  let student: string;

  const registerTrainer = async (email: string) => {
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'João Silva',
        email,
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    return login(email);
  };

  beforeEach(async () => {
    ({ app } = await startIdentityApi());
    trainer = await registerTrainer('t@exemplo.com');
    other = await registerTrainer('outro@exemplo.com');
    const invite = await http().post('/v1/invites').set(bearer(trainer)).send({}).expect(201);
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
    student = await login('ana@exemplo.com');
  });

  afterEach(async () => {
    await app?.close();
  });

  it('aluno e treinador conversam; reenvio não duplica; outro treinador recebe 404', async () => {
    const list = await http().get('/v1/conversations').set(bearer(student)).expect(200);
    expect(list.body.data).toEqual([
      expect.objectContaining({
        participant: expect.objectContaining({ name: 'João Silva', role: 'TRAINER' }),
        unreadCount: 0,
        readOnly: false,
      }),
    ]);
    const conversationId = list.body.data[0].id as string;
    const body = { messageId: MESSAGE, text: 'Consegui aumentar a carga!' };

    const sent = await http()
      .post(`/v1/conversations/${conversationId}/messages`)
      .set(bearer(student))
      .send(body)
      .expect(201);
    await http()
      .post(`/v1/conversations/${conversationId}/messages`)
      .set(bearer(student))
      .send(body)
      .expect(201);
    expect(sent.body.data).toMatchObject({ id: MESSAGE, status: 'SENT' });

    const history = await http()
      .get(`/v1/conversations/${conversationId}/messages`)
      .set(bearer(trainer))
      .expect(200);
    expect(history.body.data).toHaveLength(1);
    const unread = await http().get('/v1/conversations').set(bearer(trainer)).expect(200);
    expect(unread.body.data[0].unreadCount).toBe(1);
    await http()
      .post(`/v1/conversations/${conversationId}/read`)
      .set(bearer(trainer))
      .send({ upToMessageId: MESSAGE })
      .expect(200);

    await http().get(`/v1/conversations/${conversationId}/messages`).set(bearer(other)).expect(404);
    const tooLong = await http()
      .post(`/v1/conversations/${conversationId}/messages`)
      .set(bearer(trainer))
      .send({ messageId: MESSAGE, text: 'a'.repeat(2001) })
      .expect(422);
    expect(tooLong.body.error.details).toEqual([expect.objectContaining({ field: 'text' })]);
  });

  it('depois de encerrar o vínculo a conversa é só leitura (409 LINK_NOT_ACTIVE)', async () => {
    const list = await http().get('/v1/conversations').set(bearer(student)).expect(200);
    const conversationId = list.body.data[0].id as string;
    await http().delete('/v1/me/link').set(bearer(student)).expect(204);

    const refused = await http()
      .post(`/v1/conversations/${conversationId}/messages`)
      .set(bearer(trainer))
      .send({ messageId: MESSAGE, text: 'Oi?' })
      .expect(409);
    expect(refused.body.error.code).toBe('LINK_NOT_ACTIVE');
    const after = await http().get('/v1/conversations').set(bearer(trainer)).expect(200);
    expect(after.body.data[0].readOnly).toBe(true);
  });
});
