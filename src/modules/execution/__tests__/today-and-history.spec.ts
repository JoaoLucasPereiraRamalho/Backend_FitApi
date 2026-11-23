import { GetTodayWorkoutQuery } from '../application/get-today-workout.query.js';
import { SessionHistoryQuery } from '../application/session-history.query.js';
import {
  batch,
  BENCH,
  ITEM_A,
  m,
  newSessionId,
  OTHER_STUDENT,
  PRESCRIBED,
  PRESCRIBED_B,
  pushWorld,
  STUDENT,
} from './push-setup.js';

function world() {
  const w = pushWorld();
  return {
    ...w,
    today: new GetTodayWorkoutQuery(
      w.uow,
      w.sessions,
      w.sessions,
      w.prescriptions,
      w.exercises,
      w.identity,
      {
        activeTrainerOf: () => Promise.resolve(null),
        unreadNotifications: () => Promise.resolve(0),
        gamificationOf: () =>
          Promise.resolve({
            currentStreak: 3,
            bestStreak: 3,
            completedWeeks: 3,
            trainedDaysThisWeek: 1,
            goalDays: 5,
          }),
      },
      w.clock,
    ),
    history: new SessionHistoryQuery(
      w.uow,
      w.sessions,
      w.sessions,
      w.prescriptions,
      w.plans,
      w.exercises,
      w.identity,
    ),
  };
}

/** Sessão completa (início, séries, fim) começando no instante dado. */
async function workout(
  w: ReturnType<typeof world>,
  studentId: string,
  startedAt: string,
  prescribed = PRESCRIBED,
  loads: number[] = [80, 82.5],
) {
  const id = newSessionId();
  const plus = (minutes: number) =>
    new Date(new Date(startedAt).getTime() + minutes * 60_000).toISOString();
  const sets =
    prescribed === PRESCRIBED
      ? loads.map((loadKg, i) =>
          m.set(id, { setNumber: i + 1, loadKg, completedAt: plus(5 + i) }, plus(5 + i)),
        )
      : [];
  // O servidor recusa instantes no futuro: o relógio anda até depois do treino.
  w.clock.set(new Date(plus(60)));
  await w.push.execute(
    studentId,
    batch(m.start(id, startedAt, prescribed), ...sets, m.finish(id, 8, plus(40))),
  );
  return id;
}

describe('GET /me/workouts/today', () => {
  it('sem histórico sugere a primeira sessão; a semana vai de segunda a domingo', async () => {
    const w = world();
    w.clock.set(new Date('2026-11-18T15:00:00Z'));

    const view = await w.today.execute(STUDENT);

    expect(view.greetingName).toBe('Ana');
    expect(view.workout).toMatchObject({
      prescribedSessionId: PRESCRIBED,
      estimatedMinutes: 12,
      exerciseCount: 2,
    });
    expect(view.workout?.items[0]).toMatchObject({
      exercise: { name: 'Supino reto' },
      previousSets: [],
      canSubstitute: true,
    });
    expect(view.weekFrequency.map((d) => d.localDate)).toEqual([
      '2026-11-16',
      '2026-11-17',
      '2026-11-18',
      '2026-11-19',
      '2026-11-20',
      '2026-11-21',
      '2026-11-22',
    ]);
    expect(view.weekFrequency.find((d) => d.isToday)?.weekday).toBe('WED');
  });

  it('rotação: depois de A vem B, depois de B volta A; em andamento manda', async () => {
    const w = world();
    await workout(w, STUDENT, '2026-11-17T20:00:00Z');
    w.clock.set(new Date('2026-11-18T12:00:00Z'));
    expect((await w.today.execute(STUDENT)).workout?.prescribedSessionId).toBe(PRESCRIBED_B);

    await workout(w, STUDENT, '2026-11-18T20:00:00Z', PRESCRIBED_B);
    w.clock.set(new Date('2026-11-19T12:00:00Z'));
    expect((await w.today.execute(STUDENT)).workout?.prescribedSessionId).toBe(PRESCRIBED);

    const running = newSessionId();
    await w.push.execute(STUDENT, batch(m.start(running, '2026-11-19T11:00:00Z', PRESCRIBED_B)));
    const view = await w.today.execute(STUDENT);
    expect(view.workout?.prescribedSessionId).toBe(PRESCRIBED_B);
    expect(view.activeSession).toMatchObject({ sessionId: running });
  });

  it('ghost data: as séries da última vez com o exercício', async () => {
    const w = world();
    await workout(w, STUDENT, '2026-11-10T20:00:00Z', PRESCRIBED, [70, 72.5]);
    await workout(w, STUDENT, '2026-11-17T20:00:00Z', PRESCRIBED, [80, 82.5]);
    await workout(w, STUDENT, '2026-11-18T20:00:00Z', PRESCRIBED_B);

    const items = (await w.today.execute(STUDENT)).workout?.items ?? [];
    expect(items.find((i) => i.prescribedItemId === ITEM_A)?.previousSets).toEqual([
      { setNumber: 1, loadKg: 80, reps: 10 },
      { setNumber: 2, loadKg: 82.5, reps: 10 },
    ]);
  });

  it('virada de dia no fuso do aluno: 23h30 de domingo em São Paulo ainda é a semana velha', async () => {
    const w = world();
    // 2026-11-23T02:30Z = domingo 22/11, 23h30 em São Paulo.
    await workout(w, STUDENT, '2026-11-23T02:30:00Z');

    w.clock.set(new Date('2026-11-23T02:50:00Z'));
    const sunday = await w.today.execute(STUDENT);
    expect(sunday.weekFrequency.at(-1)).toMatchObject({
      localDate: '2026-11-22',
      trained: true,
      isToday: true,
    });

    w.clock.set(new Date('2026-11-23T03:10:00Z'));
    const monday = await w.today.execute(STUDENT);
    expect(monday.weekFrequency[0]).toMatchObject({ localDate: '2026-11-23', isToday: true });
    expect(monday.weekFrequency.every((d) => !d.trained)).toBe(true);
  });

  it('o mesmo instante já é segunda em Tóquio', async () => {
    const w = world();
    const id = await workout(w, OTHER_STUDENT, '2026-11-22T16:00:00Z');
    w.clock.set(new Date('2026-11-22T16:00:00Z'));

    const view = await w.today.execute(OTHER_STUDENT);
    expect(view.weekFrequency[0]).toMatchObject({
      localDate: '2026-11-23',
      trained: true,
      isToday: true,
    });
    expect((await w.history.detail(OTHER_STUDENT, id)).localDate).toBe('2026-11-23');
  });
});

describe('histórico do aluno', () => {
  it('lista finalizadas, mais recentes primeiro, com cursor e filtro por dia local', async () => {
    const w = world();
    const first = await workout(w, STUDENT, '2026-11-10T20:00:00Z');
    const second = await workout(w, STUDENT, '2026-11-12T20:00:00Z', PRESCRIBED_B);
    const third = await workout(w, STUDENT, '2026-11-14T20:00:00Z');

    const page1 = await w.history.list(STUDENT, { limit: 2 });
    expect(page1.data.map((s) => s.id)).toEqual([third, second]);
    expect(page1.data[1]).toMatchObject({ workoutName: 'Treino B', status: 'FINISHED' });
    expect(page1.page.hasMore).toBe(true);
    const page2 = await w.history.list(STUDENT, {
      limit: 2,
      cursor: page1.page.nextCursor ?? undefined,
    });
    expect(page2.data.map((s) => s.id)).toEqual([first]);

    const filtered = await w.history.list(STUDENT, {
      limit: 20,
      from: '2026-11-11' as never,
      to: '2026-11-13' as never,
    });
    expect(filtered.data.map((s) => s.id)).toEqual([second]);
  });

  it('detalhe série a série com status, janela de edição; sessão de outro aluno é 404', async () => {
    const w = world();
    const id = await workout(w, STUDENT, '2026-11-17T20:00:00Z');

    const detail = await w.history.detail(STUDENT, id);
    expect(detail).toMatchObject({
      workoutName: 'Treino A',
      volumeKg: 1625,
      editableUntil: '2026-11-18T20:40:00.000Z',
    });
    expect(detail.exercises[0]).toMatchObject({
      exercise: { id: BENCH, name: 'Supino reto' },
      status: 'PARTIAL',
      sets: [expect.objectContaining({ loadKg: 80 }), expect.objectContaining({ loadKg: 82.5 })],
    });
    expect(detail.exercises[1]?.status).toBe('PENDING');
    await expect(w.history.detail(OTHER_STUDENT, id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('sessão em andamento é a ativa; sem ela, null', async () => {
    const w = world();
    expect(await w.history.active(STUDENT)).toBeNull();
    const id = newSessionId();
    await w.push.execute(STUDENT, batch(m.start(id)));
    expect(await w.history.active(STUDENT)).toMatchObject({ id, status: 'IN_PROGRESS' });
  });
});
