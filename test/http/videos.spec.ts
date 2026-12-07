import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { FakeObjectStorage } from '../../src/modules/files/__tests__/in-memory-files.js';
import { SAMPLE_BYTES } from '../../src/modules/files/__tests__/in-memory-files.js';
import { exercise } from '../../src/modules/library/__tests__/in-memory-library.js';
import type { InMemoryVideos } from '../../src/modules/videos/__tests__/in-memory-videos.js';
import type { DomainEvent } from '../../src/platform/outbox/index.js';
import { FixedClock } from '../../src/platform/clock-and-ids/index.js';
import { startIdentityApi } from './identity-app.js';

const MB = 1024 * 1024;

interface VideoItem {
  id: string;
  status: string;
}
interface Started {
  video: VideoItem;
  upload: { partSizeBytes: number; parts: { partNumber: number }[]; receivedParts: number[] };
}
const startedOf = (res: { body: unknown }) => (res.body as { data: Started }).data;
const idsOf = (res: { body: unknown }) =>
  (res.body as { data: VideoItem[] }).data.map((video) => video.id);
const fieldsOf = (res: { body: unknown }) =>
  (res.body as { error: { details: { field: string }[] } }).error.details.map((d) => d.field);
const NOW = new Date('2026-12-06T12:00:00Z');

describe('vídeos de técnica (HTTP)', () => {
  let app: NestFastifyApplication;
  let storage: FakeObjectStorage;
  let videos: InMemoryVideos;
  let outbox: DomainEvent[];
  const clock = new FixedClock(NOW);
  const squat = exercise('Agachamento livre');
  const othersExercise = exercise('Exercício de outro treinador', {
    ownerId: '00000000-0000-7000-8000-00000000ffff',
  });
  let trainerToken: string;
  let otherTrainerToken: string;
  let studentToken: string;
  let studentId: string;
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data as { accessToken: string; user: { id: string } };
  const registerTrainer = async (email: string, name: string) => {
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name,
        email,
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    return (await login(email)).accessToken;
  };
  const start = (body: Record<string, unknown> = {}, token = studentToken) =>
    http()
      .post('/v1/me/videos')
      .set(bearer(token))
      .send({
        exerciseId: squat.id,
        contentType: 'video/mp4',
        sizeBytes: 20 * MB,
        durationSeconds: 42,
        note: 'Senti o joelho',
        ...body,
      });
  /** Envia todas as partes pequenas (o total fica abaixo do declarado) e fecha. */
  const sendAll = async (videoId: string, parts: number, first = SAMPLE_BYTES.mp4) => {
    const uploadId = [...storage.uploads.keys()].at(-1)!;
    for (let n = 1; n <= parts; n++) {
      storage.putPart(uploadId, n, n === 1 ? first : new Uint8Array(100));
    }
    return http().post(`/v1/me/videos/${videoId}/complete`).set(bearer(studentToken));
  };

  beforeEach(async () => {
    clock.set(NOW);
    let library;
    ({ app, storage, videos, outbox, library } = await startIdentityApi({ clock }));
    library.exercises = [squat, othersExercise];
    trainerToken = await registerTrainer('marina@exemplo.com', 'Marina Duarte');
    otherTrainerToken = await registerTrainer('outro@exemplo.com', 'Outro Treinador');
    const invite = await http().post('/v1/invites').set(bearer(trainerToken)).send({}).expect(201);
    await http()
      .post('/v1/auth/register/student')
      .send({
        name: 'Lucas Andrade',
        email: 'lucas@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        acceptedTerms: true,
        inviteToken: (invite.body.data.url as string).split('/convite/')[1],
      })
      .expect(201);
    const student = await login('lucas@exemplo.com');
    studentToken = student.accessToken;
    studentId = student.user.id;
  });

  afterEach(async () => {
    await app?.close();
  });

  it('envio em partes: abre, retoma com o que chegou, fecha e avisa o treinador', async () => {
    const started = await start().expect(201);
    const { video, upload } = startedOf(started);
    expect(video).toMatchObject({
      status: 'UPLOADING',
      student: { id: studentId, name: 'Lucas Andrade' },
      exercise: { id: squat.id, name: 'Agachamento livre' },
      note: 'Senti o joelho',
      durationSeconds: 42,
      playbackUrl: null,
    });
    // 20 MB em partes de 8 MB: 3 partes, a última com o resto.
    expect(upload.partSizeBytes).toBe(8 * MB);
    expect(upload.parts.map((part) => part.partNumber)).toEqual([1, 2, 3]);
    expect(upload.receivedParts).toEqual([]);
    const uploadId = [...storage.uploads.keys()][0]!;
    expect(storage.uploads.get(uploadId)!.key).toBe(`videos/2026/12/${studentId}/${video.id}.mp4`);

    storage.putPart(uploadId, 1, SAMPLE_BYTES.mp4);
    const resumed = await http()
      .get(`/v1/me/videos/${video.id}/upload`)
      .set(bearer(studentToken))
      .expect(200);
    expect(resumed.body.data.receivedParts).toEqual([1]);

    const incomplete = await http()
      .post(`/v1/me/videos/${video.id}/complete`)
      .set(bearer(studentToken))
      .expect(409);
    expect(incomplete.body.error.code).toBe('VIDEO_UPLOAD_INCOMPLETE');
    expect(incomplete.body.error.details[0].missingParts).toEqual([2, 3]);

    const done = await sendAll(video.id, 3);
    expect(done.status).toBe(200);
    expect(done.body.data).toMatchObject({
      status: 'PENDING_REVIEW',
      submittedAt: NOW.toISOString(),
    });
    expect(outbox.map((event) => event.type)).toContain('VideoSubmitted');

    await http()
      .post(`/v1/me/videos/${video.id}/complete`)
      .set(bearer(studentToken))
      .expect(409)
      .expect((res) => expect(res.body.error.code).toBe('VIDEO_NOT_UPLOADING'));
  });

  it('treinador vê, assiste e revisa; o aluno recebe o comentário', async () => {
    const { video } = startedOf(await start({ sizeBytes: MB }).expect(201));
    await sendAll(video.id, 1).then((res) => expect(res.status).toBe(200));
    // Outro envio ainda em partes não aparece para o treinador.
    await start({ sizeBytes: MB }).expect(201);

    const inbox = await http().get('/v1/videos').set(bearer(trainerToken)).expect(200);
    expect(idsOf(inbox)).toEqual([video.id]);
    expect(inbox.body.data[0].playbackUrl).toBeNull();
    await http()
      .get('/v1/videos/pending-count')
      .set(bearer(trainerToken))
      .expect(200)
      .expect((res) => expect(res.body.data).toEqual({ pending: 1 }));

    const detail = await http().get(`/v1/videos/${video.id}`).set(bearer(trainerToken)).expect(200);
    expect(detail.body.data.playbackUrl).toContain(`${video.id}.mp4`);

    clock.set(new Date('2026-12-06T18:30:00Z'));
    trainerToken = (await login('marina@exemplo.com')).accessToken;
    studentToken = (await login('lucas@exemplo.com')).accessToken;
    const reviewed = await http()
      .post(`/v1/videos/${video.id}/review`)
      .set(bearer(trainerToken))
      .send({ feedback: 'Desça mais o quadril.' })
      .expect(200);
    expect(reviewed.body.data).toMatchObject({
      status: 'REVIEWED',
      feedback: 'Desça mais o quadril.',
      reviewedAt: '2026-12-06T18:30:00.000Z',
    });
    expect(outbox.map((event) => event.type)).toContain('VideoReviewed');

    const mine = await http()
      .get(`/v1/me/videos/${video.id}`)
      .set(bearer(studentToken))
      .expect(200);
    expect(mine.body.data).toMatchObject({ status: 'REVIEWED', feedback: 'Desça mais o quadril.' });
    expect(mine.body.data.playbackUrl).toContain(`${video.id}.mp4`);
    await http()
      .get('/v1/videos/pending-count')
      .set(bearer(trainerToken))
      .expect((res) => expect(res.body.data).toEqual({ pending: 0 }));
  });

  it('outro treinador e treinador sem vínculo recebem 404', async () => {
    const { video } = startedOf(await start({ sizeBytes: MB }).expect(201));
    await sendAll(video.id, 1);

    await http().get(`/v1/videos/${video.id}`).set(bearer(otherTrainerToken)).expect(404);
    await http()
      .post(`/v1/videos/${video.id}/review`)
      .set(bearer(otherTrainerToken))
      .send({})
      .expect(404);
    await http()
      .get(`/v1/videos?studentId=${studentId}`)
      .set(bearer(otherTrainerToken))
      .expect(404);

    await http().delete(`/v1/students/${studentId}/link`).set(bearer(trainerToken)).expect(204);
    await http().get(`/v1/videos/${video.id}`).set(bearer(trainerToken)).expect(404);
    const inbox = await http().get('/v1/videos').set(bearer(trainerToken)).expect(200);
    expect(inbox.body.data).toEqual([]);
    // O vídeo continua com o aluno.
    await http().get(`/v1/me/videos/${video.id}`).set(bearer(studentToken)).expect(200);
    // E sem treinador ele não envia outro.
    const unlinked = await start().expect(409);
    expect(unlinked.body.error.code).toBe('LINK_NOT_ACTIVE');
  });

  it('valida limites, exercício e formato antes e depois do envio', async () => {
    const tooLong = await start({ durationSeconds: 61, sizeBytes: 101 * MB }).expect(422);
    expect(fieldsOf(tooLong).sort()).toEqual(['durationSeconds', 'sizeBytes']);
    const foreign = await start({ exerciseId: othersExercise.id }).expect(422);
    expect(foreign.body.error.details[0].field).toBe('exerciseId');
    await start({ contentType: 'video/webm' }).expect(422);

    // Conteúdo que não é MP4/MOV: descartado com 415.
    const fake = startedOf(await start({ sizeBytes: MB }).expect(201)).video;
    const rejected = await sendAll(fake.id, 1, SAMPLE_BYTES.exe);
    expect(rejected.status).toBe(415);
    expect(videos.rows.find((row) => row.id === fake.id)).toBeUndefined();
    expect(storage.deleted).toContain(`videos/2026/12/${studentId}/${fake.id}.mp4`);
  });

  it('limite de envios em 24 horas, com o tempo de espera', async () => {
    for (let i = 0; i < 20; i++) {
      clock.set(new Date(NOW.getTime() + i * 30_000));
      await start({ sizeBytes: MB }).expect(201);
    }
    const blocked = await start({ sizeBytes: MB }).expect(429);
    expect(blocked.body.error.code).toBe('VIDEO_DAILY_LIMIT');
    // O mais antigo sai da janela 24 h depois dele: 24 h - 19 × 30 s a partir de agora.
    expect(blocked.body.error.details[0].retryAfterSeconds).toBe(24 * 3600 - 19 * 30);
  });

  it('histórico do aluno filtra por mês e status e pagina por cursor; apagar remove o arquivo', async () => {
    const created: string[] = [];
    for (const at of ['2026-10-15T10:00:00Z', '2026-11-20T10:00:00Z', '2026-12-01T10:00:00Z']) {
      clock.set(new Date(at));
      const { video } = startedOf(await start({ sizeBytes: MB }).expect(201));
      await sendAll(video.id, 1);
      created.push(video.id);
    }
    clock.set(NOW);

    const november = await http()
      .get('/v1/me/videos?month=2026-11')
      .set(bearer(studentToken))
      .expect(200);
    expect(idsOf(november)).toEqual([created[1]]);

    const first = await http().get('/v1/me/videos?limit=2').set(bearer(studentToken)).expect(200);
    expect(idsOf(first)).toEqual([created[2], created[1]]);
    expect(first.body.page.hasMore).toBe(true);
    const second = await http()
      .get(`/v1/me/videos?limit=2&cursor=${first.body.page.nextCursor}`)
      .set(bearer(studentToken))
      .expect(200);
    expect(idsOf(second)).toEqual([created[0]]);

    await http().delete(`/v1/me/videos/${created[0]}`).set(bearer(studentToken)).expect(204);
    expect(storage.deleted).toContain(`videos/2026/10/${studentId}/${created[0]}.mp4`);
    await http().get(`/v1/me/videos/${created[0]}`).set(bearer(studentToken)).expect(404);
  });
});
