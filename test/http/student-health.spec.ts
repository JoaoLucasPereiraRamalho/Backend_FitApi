import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { startIdentityApi } from './identity-app.js';

describe('dados de saúde do aluno (HTTP)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data.accessToken as string;

  let studentToken: string;
  let trainerToken: string;
  let studentId: string;

  beforeEach(async () => {
    ({ app, db } = await startIdentityApi());
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Treinador',
        email: 't@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    trainerToken = await login('t@exemplo.com');
    const invite = await http().post('/v1/invites').set(bearer(trainerToken)).send({}).expect(201);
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
    studentToken = await login('ana@exemplo.com');
  });

  afterEach(async () => {
    await app?.close();
  });

  it('anamnese: null antes, consentimento na primeira gravação, versões depois', async () => {
    const empty = await http().get('/v1/me/anamnesis').set(bearer(studentToken)).expect(200);
    expect(empty.body).toEqual({ data: null });

    const body = { objective: { goal: 'Hipertrofia' }, health: { conditions: ['Asma'] } };
    const missing = await http()
      .put('/v1/me/anamnesis')
      .set(bearer(studentToken))
      .send(body)
      .expect(422);
    expect(missing.body.error.details[0].field).toBe('acceptedHealthDataTerms');

    await http()
      .put('/v1/me/anamnesis')
      .set(bearer(studentToken))
      .send({ ...body, acceptedHealthDataTerms: true })
      .expect(200);
    const second = await http()
      .put('/v1/me/anamnesis')
      .set(bearer(studentToken))
      .send(body)
      .expect(200);

    expect(second.body.data).toMatchObject({
      version: 2,
      health: { conditions: ['Asma'] },
      updatedBy: { name: 'Ana Souza', role: 'STUDENT' },
    });
    expect(db.consentRows.filter((row) => row.type === 'HEALTH_DATA')).toHaveLength(1);
  });

  it('valida o corpo por campo e é só do aluno', async () => {
    const invalid = await http()
      .put('/v1/me/anamnesis')
      .set(bearer(studentToken))
      .send({ health: { currentPains: [{ area: 'Joelho', severity: 12 }] } })
      .expect(422);
    expect(invalid.body.error.details[0].field).toBe('health.currentPains[0].severity');
    await http().get('/v1/me/anamnesis').set(bearer(trainerToken)).expect(403);
  });

  it('treinador vinculado lê a anamnese e o aluno vê quem leu', async () => {
    await http()
      .put('/v1/me/anamnesis')
      .set(bearer(studentToken))
      .send({ health: { conditions: ['Asma'] }, acceptedHealthDataTerms: true })
      .expect(200);

    const read = await http()
      .get(`/v1/students/${studentId}/anamnesis`)
      .set(bearer(trainerToken))
      .expect(200);
    expect(read.body.data.health.conditions).toEqual(['Asma']);

    const log = await http().get('/v1/me/privacy/access-log').set(bearer(studentToken)).expect(200);
    expect(log.body.data).toEqual([
      expect.objectContaining({
        reader: expect.objectContaining({ name: 'Treinador', role: 'TRAINER' }) as unknown,
        resource: 'ANAMNESIS',
      }),
    ]);
  });

  it('treinador sem vínculo recebe 404', async () => {
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Outro',
        email: 'outro@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '654321-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    const other = await login('outro@exemplo.com');

    await http().get(`/v1/students/${studentId}/anamnesis`).set(bearer(other)).expect(404);
  });

  it('medidas: registra, lista e o treinador vinculado lê', async () => {
    const created = await http()
      .post('/v1/me/body-measurements')
      .set(bearer(studentToken))
      .send({ measuredAt: '2026-11-01T08:00:00Z', weightKg: 82.4, bodyFatPercent: 14.5 })
      .expect(201);
    expect(created.body.data).toMatchObject({ weightKg: 82.4, bodyFatPercent: 14.5 });

    const mine = await http().get('/v1/me/body-measurements').set(bearer(studentToken)).expect(200);
    expect(mine.body.data).toHaveLength(1);
    const forTrainer = await http()
      .get(`/v1/students/${studentId}/body-measurements`)
      .set(bearer(trainerToken))
      .expect(200);
    expect(forTrainer.body.data[0].weightKg).toBe(82.4);
    await http()
      .delete(`/v1/me/body-measurements/${created.body.data.id as string}`)
      .set(bearer(studentToken))
      .expect(204);
  });

  it('medidas: faixas válidas (peso 20 a 400 kg) e só o aluno registra', async () => {
    const invalid = await http()
      .post('/v1/me/body-measurements')
      .set(bearer(studentToken))
      .send({ measuredAt: '2026-11-01T08:00:00Z', weightKg: 500 })
      .expect(422);
    expect(invalid.body.error.details[0].field).toBe('weightKg');
    await http()
      .post('/v1/me/body-measurements')
      .set(bearer(trainerToken))
      .send({ measuredAt: '2026-11-01T08:00:00Z', weightKg: 80 })
      .expect(403);
  });

  it('resumo e anotações: o treinador anota e o aluno não consegue ler as anotações', async () => {
    const summary = await http()
      .get(`/v1/students/${studentId}`)
      .set(bearer(trainerToken))
      .expect(200);
    expect(summary.body.data).toMatchObject({ id: studentId, name: 'Ana Souza', status: 'ACTIVE' });

    const note = await http()
      .post(`/v1/students/${studentId}/notes`)
      .set(bearer(trainerToken))
      .send({ content: 'Prefere treinar à noite.' })
      .expect(201);
    await http()
      .patch(`/v1/students/${studentId}/notes/${note.body.data.id as string}`)
      .set(bearer(trainerToken))
      .send({ content: 'Prefere treinar cedo.' })
      .expect(200);
    const list = await http()
      .get(`/v1/students/${studentId}/notes`)
      .set(bearer(trainerToken))
      .expect(200);
    const contents = (list.body.data as { content: string }[]).map((item) => item.content);
    expect(contents).toEqual(['Prefere treinar cedo.']);

    await http().get(`/v1/students/${studentId}/notes`).set(bearer(studentToken)).expect(403);
    await http().get(`/v1/students/${studentId}`).set(bearer(studentToken)).expect(403);
  });

  it('carteira: o treinador vê o aluno vinculado; outro treinador não; aluno não acessa', async () => {
    const list = await http().get('/v1/students?sort=name').set(bearer(trainerToken)).expect(200);
    expect(list.body.data).toEqual([
      expect.objectContaining({ id: studentId, name: 'Ana Souza', status: 'ACTIVE' }),
    ]);
    expect(list.body.page).toMatchObject({ hasMore: false, nextCursor: null });

    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Outro',
        email: 'outro2@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '111111-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    const other = await login('outro2@exemplo.com');
    expect((await http().get('/v1/students').set(bearer(other)).expect(200)).body.data).toEqual([]);
    await http().get('/v1/students').set(bearer(studentToken)).expect(403);
    await http().get('/v1/students?sort=idade').set(bearer(trainerToken)).expect(422);
  });

  it('ao encerrar o vínculo, o aluno sai da lista e continua no filtro de inativos', async () => {
    await http().delete(`/v1/students/${studentId}/link`).set(bearer(trainerToken)).expect(204);

    const all = await http().get('/v1/students').set(bearer(trainerToken)).expect(200);
    const inactive = await http()
      .get('/v1/students?status=INACTIVE')
      .set(bearer(trainerToken))
      .expect(200);

    expect(all.body.data).toEqual([]);
    expect(inactive.body.data).toEqual([
      expect.objectContaining({ id: studentId, status: 'INACTIVE', linkStatus: 'ENDED' }),
    ]);
    await http().get(`/v1/students/${studentId}`).set(bearer(trainerToken)).expect(404);
  });
});
