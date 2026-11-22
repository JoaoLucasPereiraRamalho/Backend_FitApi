import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import {
  exercise,
  type InMemoryLibrary,
} from '../../src/modules/library/__tests__/in-memory-library.js';
import { startIdentityApi } from './identity-app.js';

describe('templates (HTTP)', () => {
  let app: NestFastifyApplication;
  let library: InMemoryLibrary;
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data.accessToken as string;

  let trainerToken: string;
  let studentId: string;
  let studentToken: string;
  const bench = exercise('Supino reto');

  beforeEach(async () => {
    ({ app, library } = await startIdentityApi());
    library.exercises = [bench];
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

  const body = () => ({
    studentId,
    name: 'Hipertrofia',
    startsOn: '2026-11-23',
    endsOn: '2026-12-20',
    sessions: [
      {
        name: 'Treino A',
        order: 1,
        items: [{ exerciseId: bench.id, order: 1, sets: 4, repsMin: 8, repsMax: 12 }],
      },
    ],
  });

  it('salva a ficha como template, lista, instancia um rascunho e exclui', async () => {
    const source = await http()
      .post('/v1/mesocycles')
      .set(bearer(trainerToken))
      .send(body())
      .expect(201);
    const created = await http()
      .post('/v1/templates')
      .set(bearer(trainerToken))
      .send({ name: 'ABC', description: null, fromMesocycleId: source.body.data.id })
      .expect(201);
    const id = created.body.data.id as string;
    expect(created.body.data).toMatchObject({ name: 'ABC', weeks: 4, sessionCount: 1 });
    expect(created.body.data).not.toHaveProperty('studentId');

    const list = await http().get('/v1/templates').set(bearer(trainerToken)).expect(200);
    expect(list.body.data).toEqual([expect.objectContaining({ id, itemCount: 1 })]);
    const detail = await http().get(`/v1/templates/${id}`).set(bearer(trainerToken)).expect(200);
    expect(detail.body.data.sessions[0].items[0].exercise).toMatchObject({ name: 'Supino reto' });

    const draft = await http()
      .post(`/v1/templates/${id}/instantiate`)
      .set(bearer(trainerToken))
      .send({ studentId })
      .expect(201);
    expect(draft.body.data).toMatchObject({
      status: 'DRAFT',
      studentId,
      startsOn: null,
      removedItems: [],
    });

    await http().delete(`/v1/templates/${id}`).set(bearer(trainerToken)).expect(204);
    await http().get(`/v1/templates/${id}`).set(bearer(trainerToken)).expect(404);
    await http().get(`/v1/mesocycles/${draft.body.data.id}`).set(bearer(trainerToken)).expect(200);
  });

  it('aluno não usa templates (403) e corpo inválido é 422', async () => {
    const res = await http().get('/v1/templates').set(bearer(studentToken)).expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    await http().post('/v1/templates').set(bearer(trainerToken)).send({ name: 'ABC' }).expect(422);
  });
});
