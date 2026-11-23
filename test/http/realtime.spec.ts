import type { AddressInfo } from 'node:net';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { WebSocket } from 'ws';
import { startIdentityApi } from './identity-app.js';

const MESSAGE = '00000000-0000-7000-aa00-000000000001';

/** Cliente de teste: guarda os eventos recebidos e o código de fechamento. */
function client(url: string) {
  const socket = new WebSocket(url);
  const events: { event: string; data: unknown }[] = [];
  let closeCode: number | null = null;
  socket.on('message', (raw: Buffer) => {
    events.push(JSON.parse(raw.toString()) as { event: string; data: unknown });
  });
  socket.on('close', (code) => {
    closeCode = code;
  });
  const opened = new Promise<void>((resolve) => socket.once('open', () => resolve()));
  return {
    socket,
    events,
    closeCode: () => closeCode,
    opened,
    send: (event: string, data: unknown) => socket.send(JSON.stringify({ event, data })),
  };
}

describe('tempo real (WebSocket /v1/ws)', () => {
  let app: NestFastifyApplication;
  let url: string;
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data.accessToken as string;
  let trainer: string;
  let student: string;
  const sockets: ReturnType<typeof client>[] = [];
  const open = async () => {
    const c = client(url);
    sockets.push(c);
    await c.opened;
    return c;
  };

  beforeEach(async () => {
    ({ app } = await startIdentityApi());
    await app.listen(0, '127.0.0.1');
    const { port } = app.getHttpServer().address() as AddressInfo;
    url = `ws://127.0.0.1:${port}/v1/ws`;
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'João Silva',
        email: 't@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    trainer = await login('t@exemplo.com');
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
    for (const c of sockets.splice(0)) c.socket.terminate();
    await app?.close();
  });

  it('os dois participantes recebem a mensagem nova e o aviso de leitura em tempo real', async () => {
    const ana = await open();
    const joao = await open();
    ana.send('auth', { accessToken: student });
    joao.send('auth', { accessToken: trainer });
    await vi.waitFor(() => {
      expect(ana.events.map((e) => e.event)).toContain('auth.ok');
      expect(joao.events.map((e) => e.event)).toContain('auth.ok');
    });

    const list = await http().get('/v1/conversations').set(bearer(student)).expect(200);
    const conversationId = list.body.data[0].id as string;
    await http()
      .post(`/v1/conversations/${conversationId}/messages`)
      .set(bearer(student))
      .send({ messageId: MESSAGE, text: 'Bora treinar?' })
      .expect(201);

    await vi.waitFor(() => {
      for (const c of [ana, joao]) {
        expect(c.events).toContainEqual({
          event: 'message.created',
          data: expect.objectContaining({ id: MESSAGE, text: 'Bora treinar?' }),
        });
      }
    });
    await http()
      .post(`/v1/conversations/${conversationId}/read`)
      .set(bearer(trainer))
      .send({ upToMessageId: MESSAGE })
      .expect(200);
    await vi.waitFor(() =>
      expect(ana.events).toContainEqual({
        event: 'message.read',
        data: expect.objectContaining({ conversationId, upToMessageId: MESSAGE }),
      }),
    );
    expect(joao.events.some((e) => e.event === 'message.read')).toBe(false);
  });

  it('conexão com token inválido é fechada (4401) e não recebe nada', async () => {
    const intruder = await open();
    intruder.send('auth', { accessToken: 'nao-e-um-token' });
    await vi.waitFor(() => expect(intruder.closeCode()).toBe(4401));
    expect(intruder.events).toEqual([]);
  });

  it('mensagens demais em pouco tempo fecham a conexão (4429)', async () => {
    const noisy = await open();
    noisy.send('auth', { accessToken: student });
    for (let i = 0; i < 25; i += 1) noisy.send('ping', {});
    await vi.waitFor(() => expect(noisy.closeCode()).toBe(4429));
  });
});
