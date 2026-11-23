import type { ExerciseQueries } from '../../library/index.js';
import type { PrescribedSessionQuery } from '../../prescription/index.js';
import { PULL_PAGE, PULL_SAFETY_LAG_MS, SyncPullQuery } from '../application/sync-pull.query.js';
import {
  batch,
  m,
  newSessionId,
  prescribedSession,
  pushWorld,
  STUDENT,
  TRAINER,
} from './push-setup.js';

function world() {
  const w = pushWorld();
  const state = {
    version: 1,
    active: true,
    exercisesAt: new Date('2026-11-20T10:00:00Z') as Date | null,
    trainer: TRAINER as string | null,
    unread: 2,
  };
  const prescriptions = {
    ...w.prescriptions,
    activeForStudent: () =>
      Promise.resolve(
        state.active
          ? {
              mesocycleId: prescribedSession.mesocycleId,
              mesocycleName: 'Hipertrofia',
              version: state.version,
              sessions: [prescribedSession],
            }
          : null,
      ),
  } as unknown as PrescribedSessionQuery;
  const exercises = {
    lastChangedAt: () => Promise.resolve(state.exercisesAt),
  } as unknown as ExerciseQueries;
  const pull = new SyncPullQuery(
    w.uow,
    w.sessions,
    prescriptions,
    exercises,
    {
      activeTrainerOf: () => Promise.resolve(state.trainer),
      unreadNotifications: () => Promise.resolve(state.unread),
      gamificationOf: () =>
        Promise.resolve({
          currentStreak: 4,
          bestStreak: 6,
          completedWeeks: 9,
          trainedDaysThisWeek: 2,
          goalDays: 5,
        }),
    },
    w.clock,
  );
  /** Avança o relógio para depois do atraso de segurança. */
  const settle = () => w.clock.set(new Date(w.clock.now().getTime() + PULL_SAFETY_LAG_MS + 1000));
  return { ...w, state, pull, settle };
}

describe('GET /sync/pull', () => {
  it('sem cursor devolve o estado inicial; repetir com o cursor não traz nada novo', async () => {
    const w = world();
    const first = await w.pull.execute(STUDENT);
    expect(first).toMatchObject({
      activeMesocycle: { id: prescribedSession.mesocycleId, version: 1 },
      mesocycleChanged: true,
      link: { status: 'ACTIVE', trainerId: TRAINER },
      unreadNotifications: 2,
      sessionChanges: [],
      hasMore: false,
    });

    const again = await w.pull.execute(STUDENT, first.nextPullCursor);
    expect(again).toMatchObject({ mesocycleChanged: false, sessionChanges: [] });
  });

  it('ficha nova, versão nova ou exercício alterado marcam mesocycleChanged', async () => {
    const w = world();
    let cursor = (await w.pull.execute(STUDENT)).nextPullCursor;
    const changed = async () => {
      const result = await w.pull.execute(STUDENT, cursor);
      cursor = result.nextPullCursor;
      return result.mesocycleChanged;
    };

    w.state.version = 2;
    expect(await changed()).toBe(true);
    expect(await changed()).toBe(false);
    w.state.exercisesAt = new Date('2026-11-21T10:00:00Z');
    expect(await changed()).toBe(true);
    w.state.active = false;
    const none = await w.pull.execute(STUDENT, cursor);
    expect(none).toMatchObject({ activeMesocycle: null, mesocycleChanged: true });
  });

  it('mudanças de sessão em ordem, por páginas, sem perder nem repetir', async () => {
    const w = world();
    let cursor = (await w.pull.execute(STUDENT)).nextPullCursor;
    const ids: string[] = [];
    // PULL_PAGE + 5 sessões finalizadas: obriga duas páginas.
    for (let i = 0; i < PULL_PAGE + 5; i++) {
      const id = newSessionId();
      ids.push(id);
      const start = new Date(w.clock.now().getTime() - 60_000).toISOString();
      await w.push.execute(STUDENT, batch(m.start(id, start), m.finish(id, 7, start)));
      w.clock.set(new Date(w.clock.now().getTime() + 1000));
    }
    w.settle();

    const seen: string[] = [];
    let pages = 0;
    for (;;) {
      const result = await w.pull.execute(STUDENT, cursor);
      seen.push(...result.sessionChanges.map((c) => c.sessionId));
      cursor = result.nextPullCursor;
      pages += 1;
      if (!result.hasMore) break;
    }
    expect(pages).toBe(2);
    expect(seen).toEqual(ids);
    expect((await w.pull.execute(STUDENT, cursor)).sessionChanges).toEqual([]);
  });

  it('o que mudou há menos de 5 s espera o próximo pull (transação ainda pode estar aberta)', async () => {
    const w = world();
    const cursor = (await w.pull.execute(STUDENT)).nextPullCursor;
    const id = newSessionId();
    const start = new Date(w.clock.now().getTime() - 60_000).toISOString();
    await w.push.execute(STUDENT, batch(m.start(id, start)));

    const early = await w.pull.execute(STUDENT, cursor);
    expect(early.sessionChanges).toEqual([]);
    w.settle();
    const later = await w.pull.execute(STUDENT, early.nextPullCursor);
    expect(later.sessionChanges).toEqual([
      expect.objectContaining({ sessionId: id, status: 'IN_PROGRESS', deleted: false }),
    ]);
  });

  it('exclusão e fechamento pelo servidor chegam como mudança (tombstone)', async () => {
    const w = world();
    const id = newSessionId();
    const start = new Date(w.clock.now().getTime() - 60_000).toISOString();
    await w.push.execute(STUDENT, batch(m.start(id, start), m.finish(id, 7, start)));
    w.settle();
    const cursor = (await w.pull.execute(STUDENT)).nextPullCursor;

    await w.push.execute(STUDENT, batch(m.of('SESSION_DELETE', { sessionId: id }, start)));
    w.settle();
    const result = await w.pull.execute(STUDENT, cursor);
    expect(result.sessionChanges).toEqual([
      expect.objectContaining({ sessionId: id, deleted: true, status: 'FINISHED' }),
    ]);
  });

  it('aluno sem vínculo e cursor inválido', async () => {
    const w = world();
    w.state.trainer = null;
    expect((await w.pull.execute(STUDENT)).link).toEqual({ status: 'NONE', trainerId: null });
    await expect(w.pull.execute(STUDENT, 'lixo')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });
});
