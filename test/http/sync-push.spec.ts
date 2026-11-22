import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import {
  exercise,
  type InMemoryLibrary,
} from '../../src/modules/library/__tests__/in-memory-library.js';
import type { InMemoryExecutedSessions } from '../../src/modules/execution/__tests__/in-memory-execution.js';
import { startIdentityApi } from './identity-app.js';

const uuid = (group: string, n: number) =>
  `00000000-0000-7000-${group}-${String(n).padStart(12, '0')}`;
const DEVICE = uuid('a100', 1);
const statuses = (res: { body: unknown }) =>
  (res.body as { data: { results: { status: string }[] } }).data.results.map((r) => r.status);
const SESSION = uuid('a000', 1);

describe('sincronização (HTTP)', () => {
  let app: NestFastifyApplication;
  let library: InMemoryLibrary;
  let executedSessions: InMemoryExecutedSessions;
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
    ({ app, library, executedSessions } = await startIdentityApi());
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

  /** Ficha ativa com um exercício; devolve a sessão e o item prescritos. */
  async function activeWorkout() {
    const created = await http()
      .post('/v1/mesocycles')
      .set(bearer(trainerToken))
      .send({
        studentId,
        name: 'Hipertrofia',
        sessions: [
          {
            name: 'Treino A',
            order: 1,
            items: [{ exerciseId: bench.id, order: 1, sets: 3, repsMin: 8, repsMax: 12 }],
          },
        ],
      })
      .expect(201);
    const active = await http()
      .post(`/v1/mesocycles/${created.body.data.id}/activate`)
      .set(bearer(trainerToken))
      .expect(200);
    const session = active.body.data.sessions[0];
    return {
      prescribedSessionId: session.prescribedSessionId as string,
      prescribedItemId: session.items[0].prescribedItemId as string,
    };
  }

  it('treino feito offline chega uma vez, mesmo enviado 10 vezes', async () => {
    const { prescribedSessionId, prescribedItemId } = await activeWorkout();
    const set = (n: number) => ({
      clientMutationId: uuid('b000', 10 + n),
      type: 'SET_UPSERT',
      occurredAt: `2026-11-01T20:0${n}:00Z`,
      payload: {
        sessionId: SESSION,
        setId: uuid('ac00', n),
        prescribedItemId,
        exerciseId: bench.id,
        setNumber: n,
        loadKg: 60,
        reps: 10,
        completedAt: `2026-11-01T20:0${n}:00Z`,
      },
    });
    const body = {
      deviceId: DEVICE,
      mutations: [
        {
          clientMutationId: uuid('b000', 1),
          type: 'SESSION_START',
          occurredAt: '2026-11-01T20:00:00Z',
          payload: { sessionId: SESSION, prescribedSessionId },
        },
        set(1),
        set(2),
        set(3),
        {
          clientMutationId: uuid('b000', 99),
          type: 'SESSION_FINISH',
          occurredAt: '2026-11-01T20:40:00Z',
          payload: { sessionId: SESSION, rpe: 8 },
        },
      ],
    };

    const first = await http()
      .post('/v1/sync/push')
      .set(bearer(studentToken))
      .send(body)
      .expect(200);
    expect(statuses(first)).toEqual(Array(5).fill('APPLIED'));
    expect(first.body.data.results[4].sessionSummary).toMatchObject({
      sessionId: SESSION,
      volumeKg: 1800,
      completedSets: 3,
      prescribedSets: 3,
      durationSeconds: 2400,
    });

    for (let i = 0; i < 9; i++) {
      const again = await http()
        .post('/v1/sync/push')
        .set(bearer(studentToken))
        .send(body)
        .expect(200);
      expect(new Set(statuses(again))).toEqual(new Set(['DUPLICATE']));
    }
    expect(executedSessions.list()).toEqual([
      expect.objectContaining({ id: SESSION, status: 'FINISHED', localDate: '2026-11-01' }),
    ]);
    expect(executedSessions.list()[0]?.sets).toHaveLength(3);
  });

  it('depois de sincronizar: histórico, detalhe e o treino de hoje', async () => {
    const { prescribedSessionId, prescribedItemId } = await activeWorkout();
    const today = await http().get('/v1/me/workouts/today').set(bearer(studentToken)).expect(200);
    expect(today.body.data).toMatchObject({
      greetingName: 'Ana',
      workout: { prescribedSessionId, exerciseCount: 1 },
      activeSession: null,
    });

    await http()
      .post('/v1/sync/push')
      .set(bearer(studentToken))
      .send({
        deviceId: DEVICE,
        mutations: [
          {
            clientMutationId: uuid('b000', 1),
            type: 'SESSION_START',
            occurredAt: '2026-11-01T20:00:00Z',
            payload: { sessionId: SESSION, prescribedSessionId },
          },
          {
            clientMutationId: uuid('b000', 2),
            type: 'SET_UPSERT',
            occurredAt: '2026-11-01T20:05:00Z',
            payload: {
              sessionId: SESSION,
              setId: uuid('ac00', 1),
              prescribedItemId,
              exerciseId: bench.id,
              setNumber: 1,
              loadKg: 60,
              reps: 10,
              completedAt: '2026-11-01T20:05:00Z',
            },
          },
          {
            clientMutationId: uuid('b000', 3),
            type: 'SESSION_FINISH',
            occurredAt: '2026-11-01T20:30:00Z',
            payload: { sessionId: SESSION, rpe: 7 },
          },
        ],
      })
      .expect(200);

    const list = await http().get('/v1/me/sessions').set(bearer(studentToken)).expect(200);
    expect(list.body.data).toEqual([
      expect.objectContaining({ id: SESSION, workoutName: 'Treino A', volumeKg: 600 }),
    ]);
    expect(list.body.page).toMatchObject({ hasMore: false, nextCursor: null });
    const detail = await http()
      .get(`/v1/me/sessions/${SESSION}`)
      .set(bearer(studentToken))
      .expect(200);
    expect(detail.body.data.exercises[0]).toMatchObject({
      status: 'PARTIAL',
      sets: [{ loadKg: 60 }],
    });
    const active = await http().get('/v1/me/sessions/active').set(bearer(studentToken)).expect(200);
    expect(active.body.data).toBeNull();
    const after = await http().get('/v1/me/workouts/today').set(bearer(studentToken)).expect(200);
    expect(after.body.data.workout.items[0].previousSets).toEqual([
      { setNumber: 1, loadKg: 60, reps: 10 },
    ]);
  });

  it('pull: estado inicial com vínculo e ficha ativa; depois, só o que mudou', async () => {
    const before = await http().get('/v1/sync/pull').set(bearer(studentToken)).expect(200);
    expect(before.body.data).toMatchObject({
      activeMesocycle: null,
      mesocycleChanged: false,
      link: { status: 'ACTIVE' },
      sessionChanges: [],
    });

    await activeWorkout();
    const after = await http()
      .get(`/v1/sync/pull?cursor=${before.body.data.nextPullCursor as string}`)
      .set(bearer(studentToken))
      .expect(200);
    expect(after.body.data).toMatchObject({
      mesocycleChanged: true,
      activeMesocycle: { version: 1 },
    });
    const again = await http()
      .get(`/v1/sync/pull?cursor=${after.body.data.nextPullCursor as string}`)
      .set(bearer(studentToken))
      .expect(200);
    expect(again.body.data.mesocycleChanged).toBe(false);
    await http().get('/v1/sync/pull?cursor=xyz').set(bearer(studentToken)).expect(422);
    await http().get('/v1/sync/pull').set(bearer(trainerToken)).expect(403);
  });

  it('lote malformado é 422 inteiro; treinador não usa a fila (403)', async () => {
    const res = await http()
      .post('/v1/sync/push')
      .set(bearer(studentToken))
      .send({ deviceId: DEVICE, mutations: [] })
      .expect(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    await http()
      .post('/v1/sync/push')
      .set(bearer(trainerToken))
      .send({ deviceId: DEVICE, mutations: [] })
      .expect(403);
  });
});
