import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import {
  SAMPLE_BYTES,
  type FakeObjectStorage,
  type InMemoryFiles,
} from '../../src/modules/files/__tests__/in-memory-files.js';
import { startIdentityApi } from './identity-app.js';

describe('anexos do aluno e do chat (HTTP)', () => {
  let app: NestFastifyApplication;
  let files: InMemoryFiles;
  let storage: FakeObjectStorage;
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data.accessToken as string;
  let trainer: string;
  let other: string;
  let student: string;
  let studentId: string;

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

  /** Envia um PNG pelo fluxo de duas etapas e devolve o fileId pronto. */
  const upload = async (token: string, purpose: string) => {
    const created = await http()
      .post('/v1/files/uploads')
      .set(bearer(token))
      .send({ purpose, fileName: 'exame.png', contentType: 'image/png', sizeBytes: 16 })
      .expect(201);
    const fileId = created.body.data.fileId as string;
    storage.put(files.rows.find((row) => row.id === fileId)!.storageKey, SAMPLE_BYTES.png);
    await http().post(`/v1/files/${fileId}/complete`).set(bearer(token)).expect(200);
    return fileId;
  };

  beforeEach(async () => {
    ({ app, files, storage } = await startIdentityApi());
    trainer = await registerTrainer('t@exemplo.com');
    other = await registerTrainer('outro@exemplo.com');
    const invite = await http().post('/v1/invites').set(bearer(trainer)).send({}).expect(201);
    const registered = await http()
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
    studentId = registered.body.data.userId as string;
    student = await login('ana@exemplo.com');
  });

  afterEach(async () => {
    await app?.close();
  });

  it('aluno anexa exame; treinador vinculado lê (fica no registro); outro treinador recebe 404', async () => {
    const fileId = await upload(student, 'STUDENT_UPLOAD');
    const attached = await http()
      .post('/v1/me/attachments')
      .set(bearer(student))
      .send({ fileId, title: 'Exame de sangue' })
      .expect(201);
    const attachmentId = attached.body.data.id as string;
    expect(attached.body.data).toMatchObject({
      title: 'Exame de sangue',
      contentType: 'image/png',
    });

    const list = await http()
      .get(`/v1/students/${studentId}/attachments`)
      .set(bearer(trainer))
      .expect(200);
    expect(list.body.data).toEqual([expect.objectContaining({ id: attachmentId })]);
    await http()
      .get(`/v1/students/${studentId}/attachments/${attachmentId}/download-url`)
      .set(bearer(trainer))
      .expect(200);
    await http().get(`/v1/students/${studentId}/attachments`).set(bearer(other)).expect(404);
    await http()
      .get(`/v1/students/${studentId}/attachments/${attachmentId}/download-url`)
      .set(bearer(other))
      .expect(404);

    const log = await http().get('/v1/me/privacy/access-log').set(bearer(student)).expect(200);
    expect(
      (log.body.data as { resource: string }[]).filter((e) => e.resource === 'STUDENT_ATTACHMENT'),
    ).toHaveLength(2);

    await http().delete(`/v1/me/attachments/${attachmentId}`).set(bearer(student)).expect(204);
    expect(
      (await http().get('/v1/me/attachments').set(bearer(student)).expect(200)).body.data,
    ).toEqual([]);
  });

  it('só aluno envia STUDENT_UPLOAD e anexa; arquivo de outro propósito é 422', async () => {
    await http()
      .post('/v1/files/uploads')
      .set(bearer(trainer))
      .send({
        purpose: 'STUDENT_UPLOAD',
        fileName: 'x.png',
        contentType: 'image/png',
        sizeBytes: 16,
      })
      .expect(403);
    await http().post('/v1/me/attachments').set(bearer(trainer)).send({}).expect(403);
    const chatFile = await upload(student, 'CHAT_ATTACHMENT');
    const refused = await http()
      .post('/v1/me/attachments')
      .set(bearer(student))
      .send({ fileId: chatFile, title: 'Errado' })
      .expect(422);
    expect(refused.body.error.details).toEqual([expect.objectContaining({ field: 'fileId' })]);
  });

  it('imagem no chat: a mensagem leva o anexo e só os participantes pegam a URL', async () => {
    const fileId = await upload(student, 'CHAT_ATTACHMENT');
    const conversations = await http().get('/v1/conversations').set(bearer(student)).expect(200);
    const conversationId = conversations.body.data[0].id as string;
    const messageId = '00000000-0000-7000-aa00-000000000001';

    const sent = await http()
      .post(`/v1/conversations/${conversationId}/messages`)
      .set(bearer(student))
      .send({ messageId, attachmentFileId: fileId })
      .expect(201);
    expect(sent.body.data.attachment).toMatchObject({ fileId, contentType: 'image/png' });

    const url = await http()
      .get(`/v1/conversations/${conversationId}/messages/${messageId}/attachment-url`)
      .set(bearer(trainer))
      .expect(200);
    expect(url.body.data.url).toMatch(/^https:\/\/armazenamento\.teste\//);
    await http()
      .get(`/v1/conversations/${conversationId}/messages/${messageId}/attachment-url`)
      .set(bearer(other))
      .expect(404);
  });
});
