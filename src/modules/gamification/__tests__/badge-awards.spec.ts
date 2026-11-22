import { BADGES } from '../../../../prisma/seed/badges.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import { RecalculateStudentGamificationUseCase } from '../application/recalculate-student-gamification.use-case.js';
import { GamificationSessionHook } from '../application/session-finished.hook.js';
import type { BadgeDefinition } from '../domain/model.js';
import { fact, gamificationWorld, STUDENT } from './in-memory-gamification.js';

const NOW = new Date('2026-11-22T21:30:00Z');
const CATALOG: BadgeDefinition[] = BADGES.map((badge, index) => ({ ...badge, sortOrder: index }));

function setup() {
  const world = gamificationWorld(NOW);
  world.store.catalog = CATALOG;
  const useCase = new RecalculateStudentGamificationUseCase(
    world.uow,
    world.store,
    world.facts,
    world.identity,
    world.outbox,
    world.clock,
  );
  const owned = () => (world.store.awards.get(STUDENT) ?? []).map((award) => award.badgeKey);
  return { ...world, useCase, owned };
}

const fullWeek = (monday: string) =>
  [0, 1, 2, 3, 4].map((offset) => {
    const date = new Date(`${monday}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return fact(date.toISOString().slice(0, 10));
  });

describe('concessão de badges no recálculo', () => {
  it('concede o que foi atingido, com data do Clock, origem e evidência', async () => {
    const w = setup();
    const first = fact('2026-11-16');
    w.facts.add(STUDENT, first);

    const outcome = await w.useCase.execute(STUDENT);

    expect(outcome.unlocked).toEqual([
      { key: 'FIRST_WORKOUT', name: 'Primeiro Treino', icon: 'primeiro-treino', unlockedAt: NOW },
    ]);
    expect(w.store.awards.get(STUDENT)).toEqual([
      {
        badgeKey: 'FIRST_WORKOUT',
        unlockedAt: NOW,
        origin: { type: 'SESSION', sessionId: first.sessionId },
        evidence: { sessions: 1 },
      },
    ]);
    expect(w.events).toEqual([
      {
        type: 'BadgeUnlocked',
        payload: {
          studentId: STUDENT,
          badgeKey: 'FIRST_WORKOUT',
          badgeName: 'Primeiro Treino',
          unlockedAt: NOW.toISOString(),
        },
      },
    ]);
  });

  it('rodar o recálculo duas vezes não duplica badge nem aviso', async () => {
    const w = setup();
    w.facts.add(STUDENT, ...fullWeek('2026-11-09'));
    await w.useCase.execute(STUDENT);
    const second = await w.useCase.execute(STUDENT);

    expect(w.owned()).toEqual(['FIRST_WORKOUT', 'FIRST_WEEK']);
    expect(second.unlocked).toEqual([]);
    expect(w.events).toHaveLength(2);
  });

  it('badge fica mesmo se os dados mudarem depois (RN09)', async () => {
    const w = setup();
    const week = fullWeek('2026-11-09');
    w.facts.add(STUDENT, ...week);
    await w.useCase.execute(STUDENT);

    for (const session of week) w.facts.remove(STUDENT, session.sessionId);
    const outcome = await w.useCase.execute(STUDENT);

    expect(outcome.streak.completedWeeks).toBe(0);
    expect(w.owned()).toEqual(['FIRST_WORKOUT', 'FIRST_WEEK']);
  });

  it('força só com exercício base de badgeKey e sessão que conta', async () => {
    const w = setup();
    const lift = (setId: string, key: string, loadKg: number) => ({
      setId,
      exerciseBadgeKey: key,
      loadKg,
      reps: 1,
      completedAt: new Date('2026-11-18T20:30:00Z'),
    });
    w.facts.add(
      STUDENT,
      fact('2026-11-17', { strengthSets: [lift('a', 'DEADLIFT', 205)], durationSeconds: 60 }),
      fact('2026-11-18', { strengthSets: [lift('b', 'BENCH_PRESS', 100)] }),
    );

    await w.useCase.execute(STUDENT);

    // Terra de 205 kg numa sessão de 1 minuto não conta; supino de 100 kg numa sessão válida conta.
    expect(w.owned()).toEqual(['FIRST_WORKOUT', 'BENCH_100']);
  });

  it('sessão anterior que chega depois vira a origem; a data da conquista fica', async () => {
    const w = setup();
    const later = fact('2026-11-18');
    w.facts.add(STUDENT, later);
    await w.useCase.execute(STUDENT);

    const earlier = fact('2026-11-16');
    w.facts.add(STUDENT, earlier);
    w.clock.set(new Date('2026-11-22T23:00:00Z'));
    await w.useCase.execute(STUDENT);

    expect(w.store.awards.get(STUDENT)).toEqual([
      {
        badgeKey: 'FIRST_WORKOUT',
        unlockedAt: NOW,
        origin: { type: 'SESSION', sessionId: earlier.sessionId },
        evidence: { sessions: 1 },
      },
    ]);
    expect(w.events).toHaveLength(1);
  });

  it('backfill (notify: false) concede sem avisar', async () => {
    const w = setup();
    w.facts.add(STUDENT, fact('2026-11-16'));

    await w.useCase.execute(STUDENT, { notify: false });

    expect(w.owned()).toEqual(['FIRST_WORKOUT']);
    expect(w.events).toEqual([]);
  });

  it('o gancho devolve os badges desbloqueados no resumo da sessão', async () => {
    const w = setup();
    const session = fact('2026-11-16');
    w.facts.add(STUDENT, session);

    const effects = await new GamificationSessionHook(w.useCase).onSessionFinished(
      {} as TransactionContext,
      { sessionId: session.sessionId, studentId: STUDENT },
    );

    expect(effects.unlockedBadges).toEqual([
      {
        key: 'FIRST_WORKOUT',
        name: 'Primeiro Treino',
        icon: 'primeiro-treino',
        unlockedAt: NOW.toISOString(),
      },
    ]);
  });
});
