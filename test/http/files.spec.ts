import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import {
  SAMPLE_BYTES,
  type FakeObjectStorage,
  type InMemoryFiles,
} from '../../src/modules/files/__tests__/in-memory-files.js';
import { startIdentityApi } from './identity-app.js';

describe('arquivos (HTTP)', () => {
  let app: NestFastifyApplication;
  let files: InMemoryFiles;
  let storage: FakeObjectStorage;
  let token: string;
  const http = () => request(app.getHttpServer());
  const bearer = () => ({ Authorization: `Bearer ${token}` });

  beforeEach(async () => {
    ({ app, files, storage } = await startIdentityApi());
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Treinador',
        email: 'treinador@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    token = (
      await http()
        .post('/v1/auth/login')
        .send({ email: 'treinador@exemplo.com', password: 'Senha1234' })
        .expect(200)
    ).body.data.accessToken as string;
  });

  afterEach(async () => {
    await app?.close();
  });

  it('pede a URL, envia e confirma: o arquivo fica READY com o tipo real', async () => {
    const upload = await http()
      .post('/v1/files/uploads')
      .set(bearer())
      .send({
        purpose: 'EXERCISE_MEDIA',
        fileName: 'supino.mp4',
        contentType: 'video/mp4',
        sizeBytes: 12,
      })
      .expect(201);
    const { fileId, uploadUrl, headers } = upload.body.data;
    expect(uploadUrl).toMatch(/^https:\/\/armazenamento\.teste\//);
    expect(headers).toEqual({ 'Content-Type': 'video/mp4' });

    storage.put(files.rows[0]!.storageKey, SAMPLE_BYTES.mp4);
    const done = await http().post(`/v1/files/${fileId}/complete`).set(bearer()).expect(200);

    expect(done.body.data).toMatchObject({ id: fileId, status: 'READY', contentType: 'video/mp4' });
  });

  it('tipo não aceito responde 415 e tamanho acima do limite 413', async () => {
    const base = { purpose: 'EXERCISE_MEDIA', fileName: 'x', sizeBytes: 10 };
    const unsupported = await http()
      .post('/v1/files/uploads')
      .set(bearer())
      .send({ ...base, contentType: 'image/gif' })
      .expect(415);
    expect(unsupported.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');

    const tooLarge = await http()
      .post('/v1/files/uploads')
      .set(bearer())
      .send({ ...base, contentType: 'image/png', sizeBytes: 11 * 1024 * 1024 })
      .expect(413);
    expect(tooLarge.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('valida o corpo (422) e exige login (401)', async () => {
    await http().post('/v1/files/uploads').set(bearer()).send({ purpose: 'OUTRO' }).expect(422);
    await http()
      .post('/v1/files/uploads')
      .send({ purpose: 'EXERCISE_MEDIA', fileName: 'x', contentType: 'image/png', sizeBytes: 1 })
      .expect(401);
  });

  it('o dono baixa por URL assinada; sem permissão ou id inexistente, 404', async () => {
    const upload = await http()
      .post('/v1/files/uploads')
      .set(bearer())
      .send({
        purpose: 'EXERCISE_MEDIA',
        fileName: 'foto.png',
        contentType: 'image/png',
        sizeBytes: 12,
      })
      .expect(201);
    const { fileId } = upload.body.data;
    await http().get(`/v1/files/${fileId}/download-url`).set(bearer()).expect(404);

    storage.put(files.rows[0]!.storageKey, SAMPLE_BYTES.png);
    await http().post(`/v1/files/${fileId}/complete`).set(bearer()).expect(200);
    const download = await http().get(`/v1/files/${fileId}/download-url`).set(bearer()).expect(200);

    expect(download.body.data.url).toContain('download');
    await http()
      .get('/v1/files/00000000-0000-7000-8000-000000000999/download-url')
      .set(bearer())
      .expect(404);
  });
});
