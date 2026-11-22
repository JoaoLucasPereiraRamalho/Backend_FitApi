import { addDays } from '../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { evaluateBadges, evaluateCriterion, type BadgeFacts } from '../domain/badge-rules/index.js';
import type { BadgeDefinition, SessionFact, WeekProgress } from '../domain/model.js';
import { fact } from './in-memory-gamification.js';

const MONDAY = '2026-08-03' as LocalDate;

/** Semanas a partir de 03/08; `pattern` com 1 = concluída e 0 = não. */
const weeks = (pattern: string): WeekProgress[] =>
  [...pattern].map((flag, index) => {
    const weekStart = addDays(MONDAY, index * 7);
    return {
      weekStart,
      weekEnd: addDays(weekStart, 6),
      trainedDays: [],
      goalDays: 5,
      completed: flag === '1',
      completedAt: null,
    };
  });

const facts = (overrides: Partial<BadgeFacts> = {}): BadgeFacts => ({
  countedSessions: [],
  weeks: [],
  currentStreak: 0,
  ...overrides,
});

const sessions = (count: number, overrides: Partial<SessionFact> = {}) =>
  Array.from({ length: count }, (_, i) =>
    fact(addDays('2026-08-03' as LocalDate, i), { ...overrides }),
  );

describe('critério SESSION_COUNT (primeiros passos, constância)', () => {
  it.each([
    { sessoes: 0, alvo: 1, ok: false, atual: 0 },
    { sessoes: 1, alvo: 1, ok: true, atual: 1 },
    { sessoes: 9, alvo: 10, ok: false, atual: 9 },
    { sessoes: 12, alvo: 10, ok: true, atual: 10 },
  ])('$sessoes sessões, alvo $alvo', ({ sessoes, alvo, ok, atual }) => {
    const list = sessions(sessoes);
    const result = evaluateCriterion(facts({ countedSessions: list }), {
      type: 'SESSION_COUNT',
      sessions: alvo,
    });
    expect(result.reached).toBe(ok);
    expect(result.progress).toEqual({ current: atual, target: alvo, unit: 'SESSIONS' });
    expect(result.origin).toEqual(
      ok ? { type: 'SESSION', sessionId: list[alvo - 1]!.sessionId } : null,
    );
  });
});

describe('critério COMPLETED_WEEKS (total, sem exigir sequência)', () => {
  it.each([
    { semanas: '', alvo: 1, ok: false, atual: 0, origem: null },
    { semanas: '1', alvo: 1, ok: true, atual: 1, origem: '2026-08-03' },
    { semanas: '10101', alvo: 3, ok: true, atual: 3, origem: '2026-08-31' },
    { semanas: '10100', alvo: 3, ok: false, atual: 2, origem: null },
  ])('$semanas, alvo $alvo', ({ semanas, alvo, ok, atual, origem }) => {
    const result = evaluateCriterion(facts({ weeks: weeks(semanas) }), {
      type: 'COMPLETED_WEEKS',
      weeks: alvo,
    });
    expect(result).toMatchObject({
      reached: ok,
      progress: { current: atual, target: alvo, unit: 'WEEKS' },
      origin: origem ? { type: 'WEEK', weekStart: origem } : null,
    });
  });
});

describe('critério CONSECUTIVE_WEEKS (marcos de sequência)', () => {
  it.each([
    { caso: '4 seguidas', semanas: '1111', alvo: 4, atual: 4, ok: true, origem: '2026-08-24' },
    { caso: 'quebra no meio', semanas: '11011', alvo: 4, atual: 2, ok: false, origem: null },
    {
      caso: 'atingiu e depois quebrou: continua conquistado',
      semanas: '1111000',
      alvo: 4,
      atual: 0,
      ok: true,
      origem: '2026-08-24',
    },
    {
      caso: 'recomeço conta do zero',
      semanas: '110111',
      alvo: 3,
      atual: 3,
      ok: true,
      origem: '2026-09-07',
    },
    {
      caso: 'progresso é a sequência atual',
      semanas: '111',
      alvo: 12,
      atual: 3,
      ok: false,
      origem: null,
    },
  ])('$caso', ({ semanas, alvo, atual, ok, origem }) => {
    const result = evaluateCriterion(facts({ weeks: weeks(semanas), currentStreak: atual }), {
      type: 'CONSECUTIVE_WEEKS',
      weeks: alvo,
    });
    expect(result).toMatchObject({
      reached: ok,
      progress: { current: ok ? alvo : atual, target: alvo, unit: 'WEEKS' },
      origin: origem ? { type: 'WEEK', weekStart: origem } : null,
    });
  });
});

describe('critérios de volume', () => {
  it('TOTAL_VOLUME: soma as sessões e a conquista é da sessão que cruzou o alvo', () => {
    const list = [
      fact('2026-08-03', { volumeKg: 40_000 }),
      fact('2026-08-04', { volumeKg: 40_000 }),
      fact('2026-08-05', { volumeKg: 30_000 }),
    ];
    expect(
      evaluateCriterion(facts({ countedSessions: list.slice(0, 2) }), {
        type: 'TOTAL_VOLUME',
        volumeKg: 100_000,
      }),
    ).toMatchObject({ reached: false, progress: { current: 80_000, target: 100_000, unit: 'KG' } });
    expect(
      evaluateCriterion(facts({ countedSessions: list }), {
        type: 'TOTAL_VOLUME',
        volumeKg: 100_000,
      }),
    ).toMatchObject({
      reached: true,
      origin: { type: 'SESSION', sessionId: list[2]!.sessionId },
      evidence: { volumeKg: 110_000 },
    });
  });

  it.each([
    { volumes: [9_999.5], ok: false, atual: 9_999.5 },
    { volumes: [10_000], ok: true, atual: 10_000 },
    { volumes: [4_000, 12_000, 15_000], ok: true, atual: 10_000 },
    { volumes: [], ok: false, atual: 0 },
  ])('SESSION_VOLUME com sessões $volumes', ({ volumes, ok, atual }) => {
    const list = volumes.map((volumeKg, i) => fact(addDays(MONDAY, i), { volumeKg }));
    const result = evaluateCriterion(facts({ countedSessions: list }), {
      type: 'SESSION_VOLUME',
      volumeKg: 10_000,
    });
    expect(result).toMatchObject({ reached: ok, progress: { current: atual, target: 10_000 } });
    if (ok)
      expect(result.origin).toEqual({
        type: 'SESSION',
        sessionId: list[1]?.sessionId ?? list[0]!.sessionId,
      });
  });
});

describe('critério EXERCISE_LOAD (força, RN10)', () => {
  const lift = (setId: string, key: string, loadKg: number, at: string, reps = 1) => ({
    setId,
    exerciseBadgeKey: key,
    loadKg,
    reps,
    completedAt: new Date(at),
  });
  const deadlift = { type: 'EXERCISE_LOAD' as const, exerciseBadgeKey: 'DEADLIFT', loadKg: 200 };

  it.each([
    { caso: 'abaixo da carga', cargas: [180], ok: false, atual: 180 },
    { caso: 'exatamente a carga', cargas: [200], ok: true, atual: 200 },
    { caso: 'acima da carga', cargas: [150, 210], ok: true, atual: 200 },
  ])('$caso', ({ cargas, ok, atual }) => {
    const session = fact('2026-08-03', {
      strengthSets: cargas.map((load, i) =>
        lift(`set-${i}`, 'DEADLIFT', load, `2026-08-03T20:0${i}:00Z`),
      ),
    });
    expect(evaluateCriterion(facts({ countedSessions: [session] }), deadlift)).toMatchObject({
      reached: ok,
      progress: { current: atual, target: 200, unit: 'KG' },
    });
  });

  it('só vale o exercício base do badgeKey do critério', () => {
    const session = fact('2026-08-03', {
      strengthSets: [lift('s-1', 'SQUAT', 250, '2026-08-03T20:00:00Z')],
    });
    expect(evaluateCriterion(facts({ countedSessions: [session] }), deadlift)).toMatchObject({
      reached: false,
      progress: { current: 0 },
    });
  });

  it('a conquista é da primeira série que atingiu a carga, na ordem em que foi feita', () => {
    const early = fact('2026-08-03', {
      strengthSets: [lift('s-b', 'DEADLIFT', 205, '2026-08-03T20:10:00Z', 2)],
    });
    const later = fact('2026-08-05', {
      strengthSets: [lift('s-a', 'DEADLIFT', 220, '2026-08-05T20:00:00Z')],
    });
    expect(evaluateCriterion(facts({ countedSessions: [later, early] }), deadlift)).toMatchObject({
      reached: true,
      origin: { type: 'SESSION', sessionId: early.sessionId },
      evidence: { setId: 's-b', loadKg: 205, reps: 2 },
    });
  });
});

describe('catálogo', () => {
  it('avalia cada badge do catálogo pelo critério dele', () => {
    const catalog: BadgeDefinition[] = [
      {
        key: 'FIRST_WORKOUT',
        name: 'Primeiro Treino',
        description: '',
        category: 'CONSISTENCY',
        icon: 'primeiro-treino',
        criterion: { type: 'SESSION_COUNT', sessions: 1 },
        sortOrder: 1,
      },
      {
        key: 'STREAK_4',
        name: 'Embalado',
        description: '',
        category: 'CONSISTENCY',
        icon: 'embalado',
        criterion: { type: 'CONSECUTIVE_WEEKS', weeks: 4 },
        sortOrder: 2,
      },
    ];
    const result = evaluateBadges(catalog, facts({ countedSessions: sessions(1) }));
    expect([...result].map(([key, evaluation]) => [key, evaluation.reached])).toEqual([
      ['FIRST_WORKOUT', true],
      ['STREAK_4', false],
    ]);
  });
});
