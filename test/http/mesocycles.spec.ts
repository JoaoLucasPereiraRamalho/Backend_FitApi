import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import {
  exercise,
  type InMemoryLibrary,
} from '../../src/modules/library/__tests__/in-memory-library.js';
import { startIdentityApi } from './identity-app.js';

describe('fichas (HTTP)', () => {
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

  const body = (name = 'Hipertrofia') => ({
    studentId,
    name,
    sessions: [
      {
        name: 'Treino A',
        order: 1,
        items: [{ exerciseId: bench.id, order: 1, sets: 4, repsMin: 8, repsMax: 12 }],
      },
    ],
  });

  it('cria, lê, salva com a versão, lista e exclui o rascunho', async () => {
    const created = await http()
      .post('/v1/mesocycles')
      .set(bearer(trainerToken))
      .send(body())
      .expect(201);
    const id = created.body.data.id as string;
    expect(created.body.data.sessions[0].items[0]).toMatchObject({
      restSeconds: 60,
      exercise: { name: 'Supino reto' },
    });

    const { studentId: _s, ...content } = body('Força');
    const saved = await http()
      .put(`/v1/mesocycles/${id}`)
      .set(bearer(trainerToken))
      .send({ ...content, version: 1 })
      .expect(200);
    expect(saved.body.data).toMatchObject({ name: 'Força', version: 2 });
    const conflict = await http()
      .put(`/v1/mesocycles/${id}`)
      .set(bearer(trainerToken))
      .send({ ...content, version: 1 })
      .expect(409);
    expect(conflict.body.error.code).toBe('VERSION_CONFLICT');

    await http().get(`/v1/mesocycles/${id}`).set(bearer(studentToken)).expect(200);
    const list = await http()
      .get(`/v1/mesocycles?studentId=${studentId}`)
      .set(bearer(trainerToken))
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    await http().delete(`/v1/mesocycles/${id}`).set(bearer(trainerToken)).expect(204);
    await http().get(`/v1/mesocycles/${id}`).set(bearer(trainerToken)).expect(404);
  });

  it('erros do domínio voltam como 422 no campo do item', async () => {
    const invalid = body();
    invalid.sessions[0]!.items[0]!.sets = 30;
    const res = await http()
      .post('/v1/mesocycles')
      .set(bearer(trainerToken))
      .send(invalid)
      .expect(422);

    expect(res.body.error.details).toEqual([
      expect.objectContaining({ field: 'sessions[0].items[0].sets', rule: 'range' }),
    ]);
  });
});
