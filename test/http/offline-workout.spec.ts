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

describe('treino offline de ponta a ponta (HTTP)', () => {
  let app: NestFastifyApplication;
  let library: InMemoryLibrary;
  let executedSessions: InMemoryExecutedSessions;
  let outbox: { type: string; payload: unknown }[];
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
    ({ app, library, executedSessions, outbox } = await startIdentityApi());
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

  it('executa offline, perde a resposta no meio, reenvia a fila e vê no histórico', async () => {
    const { prescribedSessionId, prescribedItemId } = await activeWorkout();
    // A fila do aparelho, gravada sem rede: ids gerados na hora de registrar.
    let n = 0;
    const next = () => uuid('b000', ++n);
    const minute = (m: number) => `2026-11-01T20:${String(m).padStart(2, '0')}:00Z`;
    const queue = [
      {
        clientMutationId: next(),
        type: 'SESSION_START',
        occurredAt: minute(0),
        payload: { sessionId: SESSION, prescribedSessionId },
      },
      ...[1, 2, 3].map((setNumber) => ({
        clientMutationId: next(),
        type: 'SET_UPSERT',
        occurredAt: minute(setNumber * 4),
        payload: {
          sessionId: SESSION,
          setId: uuid('ac00', setNumber),
          prescribedItemId,
          exerciseId: bench.id,
          setNumber,
          loadKg: 70 + setNumber * 2.5,
          reps: 10,
          actualRestSeconds: 90,
          completedAt: minute(setNumber * 4),
        },
      })),
      {
        clientMutationId: next(),
        type: 'EXERCISE_NOTE',
        occurredAt: minute(14),
        payload: { sessionId: SESSION, prescribedItemId, text: 'Última série pesada.' },
      },
      {
        clientMutationId: next(),
        type: 'SESSION_FINISH',
        occurredAt: minute(45),
        payload: { sessionId: SESSION, rpe: 9 },
      },
    ];
    const send = (mutations: unknown[]) =>
      http()
        .post('/v1/sync/push')
        .set(bearer(studentToken))
        .send({ deviceId: DEVICE, mutations })
        .expect(200);

    // Ao reconectar, o primeiro envio chega ao servidor, mas a resposta se perde no caminho.
    await send(queue.slice(0, 3));
    // O aparelho não sabe o que entrou e reenvia a fila inteira.
    const retry = await send(queue);

    expect(statuses(retry)).toEqual([
      'DUPLICATE',
      'DUPLICATE',
      'DUPLICATE',
      'APPLIED',
      'APPLIED',
      'APPLIED',
    ]);
    const summary = (retry.body as { data: { results: { sessionSummary?: unknown }[] } }).data
      .results[5]?.sessionSummary;
    expect(summary).toMatchObject({
      sessionId: SESSION,
      durationSeconds: 45 * 60,
      volumeKg: 2250,
      completedSets: 3,
      prescribedSets: 3,
      // O treino de 01/11 só chega agora, bem depois da janela de sincronização tardia (7 dias).
      countedForGamification: false,
      notCountedReason: 'LATE_SYNC_WINDOW_EXPIRED',
      lateAccepted: false,
    });

    const history = await http().get('/v1/me/sessions').set(bearer(studentToken)).expect(200);
    expect(history.body.data).toEqual([
      expect.objectContaining({
        id: SESSION,
        prescribedSessionId,
        workoutName: 'Treino A',
        localDate: '2026-11-01',
        rpe: 9,
        volumeKg: 2250,
      }),
    ]);
    const detail = await http()
      .get(`/v1/me/sessions/${SESSION}`)
      .set(bearer(studentToken))
      .expect(200);
    expect(detail.body.data.exercises).toEqual([
      expect.objectContaining({
        status: 'DONE',
        note: 'Última série pesada.',
        sets: [
          expect.objectContaining({ setNumber: 1, loadKg: 72.5 }),
          expect.objectContaining({ setNumber: 2, loadKg: 75 }),
          expect.objectContaining({ setNumber: 3, loadKg: 77.5 }),
        ],
      }),
    ]);
    const timeline = await http()
      .get(`/v1/sessions/timeline?studentId=${studentId}`)
      .set(bearer(trainerToken))
      .expect(200);
    expect(timeline.body.data).toEqual([
      expect.objectContaining({
        sessionId: SESSION,
        student: { id: studentId, name: 'Ana Souza' },
        workoutName: 'Treino A',
        localDate: '2026-11-01',
        rpe: 9,
        highRpe: true,
        hasNotes: true,
      }),
    ]);
    await http().get('/v1/sessions/timeline').set(bearer(studentToken)).expect(403);
    const mine = await http()
      .get('/v1/me/progress?period=ALL')
      .set(bearer(studentToken))
      .expect(200);
    expect(mine.body.data).toMatchObject({
      metric: 'VOLUME',
      availableExercises: [{ id: bench.id, name: 'Supino reto' }],
    });
    expect((mine.body.data.points as unknown[])[0]).toMatchObject({
      weekStart: '2026-10-26',
      value: 2250,
    });
    const load = await http()
      .get(`/v1/students/${studentId}/progress?metric=LOAD&period=ALL&exerciseId=${bench.id}`)
      .set(bearer(trainerToken))
      .expect(200);
    expect((load.body.data.points as unknown[])[0]).toMatchObject({ value: 77.5 });
    await http().get('/v1/me/progress?metric=LOAD').set(bearer(studentToken)).expect(422);
    const dashboard = await http().get('/v1/dashboard').set(bearer(trainerToken)).expect(200);
    expect(dashboard.body.data.cards.activeStudents).toEqual({ value: 1, variationThisMonth: 1 });
    expect(dashboard.body.data.recentActivities).toEqual([
      expect.objectContaining({ sessionId: SESSION, workoutName: 'Treino A' }),
    ]);
    await http().get('/v1/dashboard').set(bearer(studentToken)).expect(403);
    expect(executedSessions.list()).toHaveLength(1);
    expect(outbox.filter((event) => event.type === 'SessionFinished')).toEqual([
      expect.objectContaining({ payload: expect.objectContaining({ sessionId: SESSION }) }),
    ]);
  });
});
