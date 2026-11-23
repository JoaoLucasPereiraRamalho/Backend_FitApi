import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { exercise } from '../../src/modules/library/__tests__/in-memory-library.js';
import { FixedClock } from '../../src/platform/clock-and-ids/index.js';
import { startIdentityApi } from './identity-app.js';

const uuid = (group: string, n: number) =>
  `00000000-0000-7000-${group}-${String(n).padStart(12, '0')}`;
const DEVICE = uuid('a100', 1);
const SESSION = uuid('a000', 1);
// Sexta 20/11/2026, 21:00 em São Paulo.
const NOW = new Date('2026-11-21T00:00:00Z');

describe('gamificação (HTTP)', () => {
  let app: NestFastifyApplication;
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data.accessToken as string;
  const bench = exercise('Supino reto');
  let trainerToken: string;
  let otherTrainerToken: string;
  let studentToken: string;
  let studentId: string;

  const registerTrainer = async (email: string) => {
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Treinador',
        email,
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    return login(email);
  };

  beforeEach(async () => {
    let library;
    ({ app, library } = await startIdentityApi({ clock: new FixedClock(NOW) }));
    library.exercises = [bench];
    trainerToken = await registerTrainer('t@exemplo.com');
    otherTrainerToken = await registerTrainer('outro@exemplo.com');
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

  /** Ficha ativa com 3 séries e o treino de hoje feito e sincronizado. */
  async function trainToday() {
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
    const set = (n: number) => ({
      clientMutationId: uuid('b000', 10 + n),
      type: 'SET_UPSERT',
      occurredAt: `2026-11-20T23:1${n}:00Z`,
      payload: {
        sessionId: SESSION,
        setId: uuid('ac00', n),
        prescribedItemId: session.items[0].prescribedItemId,
        exerciseId: bench.id,
        setNumber: n,
        loadKg: 60,
        reps: 10,
        completedAt: `2026-11-20T23:1${n}:00Z`,
      },
    });
    const pushed = await http()
      .post('/v1/sync/push')
      .set(bearer(studentToken))
      .send({
        deviceId: DEVICE,
        mutations: [
          {
            clientMutationId: uuid('b000', 1),
            type: 'SESSION_START',
            occurredAt: '2026-11-20T23:00:00Z',
            payload: { sessionId: SESSION, prescribedSessionId: session.prescribedSessionId },
          },
          set(1),
          set(2),
          set(3),
          {
            clientMutationId: uuid('b000', 99),
            type: 'SESSION_FINISH',
            occurredAt: '2026-11-20T23:40:00Z',
            payload: { sessionId: SESSION, rpe: 8 },
          },
        ],
      })
      .expect(200);
    return pushed.body.data.results[4].sessionSummary as Record<string, unknown>;
  }

  it('o resumo do treino já volta avaliado e com o badge, e as leituras mostram o mesmo', async () => {
    const summary = await trainToday();
    expect(summary).toMatchObject({
      countedForGamification: true,
      notCountedReason: null,
      lateAccepted: null,
      unlockedBadges: [expect.objectContaining({ key: 'FIRST_WORKOUT', name: 'Primeiro Treino' })],
    });

    const overview = await http().get('/v1/me/gamification').set(bearer(studentToken)).expect(200);
    expect(overview.body.data).toMatchObject({
      weeklyGoalDays: 5,
      currentStreak: 0,
      currentWeek: {
        weekStart: '2026-11-16',
        weekEnd: '2026-11-22',
        trainedDays: 1,
        remainingDays: 4,
        completed: false,
        trainedLocalDates: ['2026-11-20'],
      },
      recentBadges: [expect.objectContaining({ key: 'FIRST_WORKOUT' })],
      streakAtRisk: false,
    });

    const unlocked = await http()
      .get('/v1/me/badges?state=UNLOCKED')
      .set(bearer(studentToken))
      .expect(200);
    expect((unlocked.body.data as { key: string }[]).map((b) => b.key)).toEqual(['FIRST_WORKOUT']);
    const detail = await http()
      .get('/v1/me/badges/FIRST_WORKOUT')
      .set(bearer(studentToken))
      .expect(200);
    expect(detail.body.data).toMatchObject({
      state: 'UNLOCKED',
      origin: { type: 'SESSION', sessionId: SESSION },
      progress: { current: 1, target: 1, percent: 100 },
    });

    const week = await http()
      .get('/v1/me/gamification/weeks/2026-11-16')
      .set(bearer(studentToken))
      .expect(200);
    expect(week.body.data.days).toEqual([{ localDate: '2026-11-20', valid: true, reason: null }]);
    const weeks = await http()
      .get('/v1/me/gamification/weeks')
      .set(bearer(studentToken))
      .expect(200);
    expect(weeks.body.data).toHaveLength(1);

    const today = await http().get('/v1/me/workouts/today').set(bearer(studentToken)).expect(200);
    expect(today.body.data.gamification).toEqual({
      currentStreak: 0,
      trainedDaysThisWeek: 1,
      goalDays: 5,
    });
    const pull = await http().get('/v1/sync/pull').set(bearer(studentToken)).expect(200);
    expect(pull.body.data.gamification).toEqual({
      currentStreak: 0,
      bestStreak: 0,
      completedWeeks: 0,
    });
  });

  it('treinador vê só os próprios alunos; outro treinador recebe 404', async () => {
    await trainToday();

    const card = await http()
      .get(`/v1/students/${studentId}/gamification`)
      .set(bearer(trainerToken))
      .expect(200);
    expect(card.body.data).toMatchObject({
      trainedDaysThisWeek: 1,
      goalDays: 5,
      latestBadges: [expect.objectContaining({ key: 'FIRST_WORKOUT' })],
    });
    await http()
      .get(`/v1/students/${studentId}/gamification`)
      .set(bearer(otherTrainerToken))
      .expect(404);
    const badges = await http()
      .get(`/v1/students/${studentId}/badges?state=UNLOCKED`)
      .set(bearer(trainerToken))
      .expect(200);
    expect((badges.body.data as { key: string }[]).map((b) => b.key)).toEqual(['FIRST_WORKOUT']);
    const weeks = await http()
      .get(`/v1/students/${studentId}/gamification/weeks`)
      .set(bearer(trainerToken))
      .expect(200);
    expect(weeks.body.data).toHaveLength(1);
    await http().get(`/v1/students/${studentId}/badges`).set(bearer(otherTrainerToken)).expect(404);
    await http()
      .get(`/v1/students/${studentId}/gamification/weeks`)
      .set(bearer(otherTrainerToken))
      .expect(404);

    const portfolio = await http()
      .get('/v1/gamification/portfolio')
      .set(bearer(trainerToken))
      .expect(200);
    expect(portfolio.body.data).toEqual([
      expect.objectContaining({
        student: { id: studentId, name: 'Ana Souza' },
        latestBadge: expect.objectContaining({ key: 'FIRST_WORKOUT' }),
      }),
    ]);
    const empty = await http()
      .get('/v1/gamification/portfolio')
      .set(bearer(otherTrainerToken))
      .expect(200);
    expect(empty.body.data).toEqual([]);
  });

  it('papel errado é 403; semana que não começa na segunda é 422; badge inexistente é 404', async () => {
    await http().get('/v1/gamification/portfolio').set(bearer(studentToken)).expect(403);
    await http().get('/v1/me/gamification').set(bearer(trainerToken)).expect(403);
    const invalid = await http()
      .get('/v1/me/gamification/weeks/2026-11-18')
      .set(bearer(studentToken))
      .expect(422);
    expect(invalid.body.error.details).toEqual([expect.objectContaining({ field: 'weekStart' })]);
    await http().get('/v1/me/badges/NAO_EXISTE').set(bearer(studentToken)).expect(404);
  });

  it('não existe rota de escrita na gamificação (RN12)', async () => {
    for (const method of ['post', 'put', 'patch', 'delete'] as const) {
      for (const path of ['/v1/me/gamification', '/v1/me/badges/FIRST_WORKOUT']) {
        const res = await http()[method](path).set(bearer(studentToken)).send({});
        expect([404, 405], `${method.toUpperCase()} ${path}`).toContain(res.status);
      }
      const trainer = await http()
        [method](`/v1/students/${studentId}/gamification`)
        .set(bearer(trainerToken))
        .send({ currentStreak: 99 });
      expect([404, 405]).toContain(trainer.status);
    }
  });
});
