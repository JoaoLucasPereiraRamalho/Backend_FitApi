import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import {
  exercise,
  type InMemoryLibrary,
} from '../../src/modules/library/__tests__/in-memory-library.js';
import { startIdentityApi } from './identity-app.js';

describe('treino do aluno (HTTP)', () => {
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

  it('sem ficha ativa a resposta é vazia; depois de ativar, sessões e prévia', async () => {
    const empty = await http().get('/v1/me/mesocycle/active').set(bearer(studentToken)).expect(200);
    expect(empty.body.data).toBeNull();
    const none = await http().get('/v1/me/workouts').set(bearer(studentToken)).expect(200);
    expect(none.body.data).toEqual([]);

    const created = await http()
      .post('/v1/mesocycles')
      .set(bearer(trainerToken))
      .send({
        studentId,
        name: 'Hipertrofia',
        sessions: [
          {
            name: 'Treino A',
            subtitle: 'Peito',
            order: 1,
            items: [{ exerciseId: bench.id, order: 1, sets: 4, repsMin: 8, repsMax: 12 }],
          },
        ],
      })
      .expect(201);
    await http()
      .post(`/v1/mesocycles/${created.body.data.id}/activate`)
      .set(bearer(trainerToken))
      .expect(200);

    const active = await http()
      .get('/v1/me/mesocycle/active')
      .set(bearer(studentToken))
      .expect(200);
    expect(active.body.data).toMatchObject({ status: 'ACTIVE', name: 'Hipertrofia' });
    const list = await http().get('/v1/me/workouts').set(bearer(studentToken)).expect(200);
    expect(list.body.data).toEqual([
      expect.objectContaining({ name: 'Treino A', subtitle: 'Peito', exerciseCount: 1 }),
    ]);
    const id = list.body.data[0].prescribedSessionId as string;
    const detail = await http().get(`/v1/me/workouts/${id}`).set(bearer(studentToken)).expect(200);
    expect(detail.body.data.items[0]).toMatchObject({ sets: 4, exercise: { name: 'Supino reto' } });

    await http()
      .get('/v1/me/workouts/00000000-0000-7000-8000-000000000099')
      .set(bearer(studentToken))
      .expect(404);
  });

  it('treinador não usa as rotas do aluno (403)', async () => {
    const res = await http().get('/v1/me/workouts').set(bearer(trainerToken)).expect(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
