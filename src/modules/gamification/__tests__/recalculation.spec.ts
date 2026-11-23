import { RecalculateStudentGamificationUseCase } from '../application/recalculate-student-gamification.use-case.js';
import { GamificationSessionHook } from '../application/session-finished.hook.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import { fact, gamificationWorld, STUDENT } from './in-memory-gamification.js';

// Domingo 22/11/2026, 18:30 em São Paulo: a semana atual (16 a 22/11) ainda não fechou.
const NOW = new Date('2026-11-22T21:30:00Z');

function setup() {
  const world = gamificationWorld(NOW);
  const useCase = new RecalculateStudentGamificationUseCase(
    world.uow,
    world.store,
    world.facts,
    world.identity,
    world.outbox,
    world.clock,
  );
  const weeks = () =>
    [...(world.store.weeks.get(STUDENT)?.values() ?? [])].map((w) => [
      w.weekStart,
      w.trainedDays,
      w.completedAt !== null,
    ]);
  return { ...world, useCase, weeks };
}

const fullWeek = (monday: number, month = '11') =>
  [0, 1, 2, 3, 4].map((offset) =>
    fact(`2026-${month}-${String(monday + offset).padStart(2, '0')}`),
  );

describe('recálculo do aluno: sessões → dias → semanas → sequência', () => {
  it('monta o estado a partir das sessões e semana atual incompleta não quebra a sequência', async () => {
    const w = setup();
    w.facts.add(
      STUDENT,
      ...fullWeek(2),
      ...fullWeek(9),
      ...[16, 17, 18, 19].map((day) => fact(`2026-11-${day}`)),
      fact('2026-11-20', { durationSeconds: 5 * 60 }),
    );

    const outcome = await w.useCase.execute(STUDENT);

    expect(w.weeks()).toEqual([
      ['2026-11-02', 5, true],
      ['2026-11-09', 5, true],
      ['2026-11-16', 4, false],
    ]);
    expect(outcome.streak).toEqual({ current: 2, best: 2, completedWeeks: 2 });
    expect(w.store.states.get(STUDENT)).toMatchObject({
      currentStreak: 2,
      bestStreak: 2,
      completedWeeks: 2,
      countedSessions: 14,
      totalVolumeKg: 70_000,
      recalculatedAt: NOW,
    });
    expect(w.store.days.get(STUDENT)?.get('2026-11-20')).toMatchObject({
      valid: false,
      reason: 'SHORTER_THAN_15_MINUTES',
    });
  });

  it('o quinto dia conclui a semana atual na hora e a sequência sobe', async () => {
    const w = setup();
    w.facts.add(STUDENT, ...fullWeek(9), ...[16, 17, 18, 19].map((d) => fact(`2026-11-${d}`)));
    expect((await w.useCase.execute(STUDENT)).streak.current).toBe(1);

    const fifth = fact('2026-11-21', { finishedAt: new Date('2026-11-21T19:00:00Z') });
    w.facts.add(STUDENT, fifth);
    const outcome = await w.useCase.execute(STUDENT);

    expect(outcome.streak).toEqual({ current: 2, best: 2, completedWeeks: 2 });
    expect(w.store.weeks.get(STUDENT)?.get('2026-11-16')?.completedAt).toEqual(fifth.finishedAt);
  });

  it('rodar de novo com os mesmos fatos dá o mesmo estado', async () => {
    const w = setup();
    w.facts.add(STUDENT, ...fullWeek(2), ...fullWeek(9), fact('2026-11-16'));
    await w.useCase.execute(STUDENT);
    const snapshot = structuredClone({
      days: w.store.days,
      weeks: w.store.weeks,
      state: w.store.states,
    });

    await w.useCase.execute(STUDENT);

    expect({ days: w.store.days, weeks: w.store.weeks, state: w.store.states }).toEqual(snapshot);
  });

  it('semana passada que fechou incompleta zera a sequência atual, o recorde fica', async () => {
    const w = setup();
    w.facts.add(STUDENT, ...fullWeek(19, '10'), ...fullWeek(26, '10'), fact('2026-11-03'));
    const outcome = await w.useCase.execute(STUDENT);
    expect(outcome.streak).toEqual({ current: 0, best: 2, completedWeeks: 2 });
  });

  it('sessão excluída sai do cálculo: a semana volta a incompleta e a linha fica zerada', async () => {
    const w = setup();
    const week = fullWeek(9);
    w.facts.add(STUDENT, ...week);
    await w.useCase.execute(STUDENT);

    for (const session of week) w.facts.remove(STUDENT, session.sessionId);
    const outcome = await w.useCase.execute(STUDENT);

    expect(outcome.streak).toEqual({ current: 0, best: 0, completedWeeks: 0 });
    expect(w.weeks()).toEqual([['2026-11-09', 0, false]]);
    expect(w.store.days.get(STUDENT)?.size).toBe(0);
  });

  it('a meta gravada na semana vale para ela; semana nova usa a meta vigente', async () => {
    const w = setup();
    w.facts.add(STUDENT, ...['09', '11', '13'].map((d) => fact(`2026-11-${d}`)));
    w.settings.weeklyGoalDays = 3;
    expect((await w.useCase.execute(STUDENT)).weeks[0]).toMatchObject({
      goalDays: 3,
      completed: true,
    });

    w.settings.weeklyGoalDays = 5;
    w.facts.add(STUDENT, ...[16, 18, 20].map((d) => fact(`2026-11-${d}`)));
    const outcome = await w.useCase.execute(STUDENT);

    expect(outcome.weeks.map((week) => [week.weekStart, week.goalDays, week.completed])).toEqual([
      ['2026-11-09', 3, true],
      ['2026-11-16', 5, false],
    ]);
  });
});

describe('gancho da sessão finalizada', () => {
  it('recalcula na transação recebida e devolve a avaliação da sessão', async () => {
    const w = setup();
    const short = fact('2026-11-22', { durationSeconds: 10 * 60 });
    w.facts.add(STUDENT, fact('2026-11-21'), short);
    const hook = new GamificationSessionHook(w.useCase);

    const effects = await hook.onSessionFinished({} as TransactionContext, {
      sessionId: short.sessionId,
      studentId: STUDENT,
    });

    expect(effects).toEqual({
      countedForGamification: false,
      notCountedReason: 'SHORTER_THAN_15_MINUTES',
      lateAccepted: null,
      unlockedBadges: [],
      pendingConfirmations: [],
    });
    expect(w.store.states.get(STUDENT)?.countedSessions).toBe(1);
  });
});
