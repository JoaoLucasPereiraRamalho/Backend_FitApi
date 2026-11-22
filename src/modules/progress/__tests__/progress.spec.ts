import { FixedClock } from '../../../platform/clock-and-ids/index.js';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import type { StudentRoster } from '../../students/index.js';
import { GetProgressQuery } from '../application/get-progress.query.js';
import type { PerformedSetRow } from '../application/ports/performed-sets.reader.js';
import { InMemoryPerformedSetsReader } from './in-memory-performed-sets.js';

const ANA = '00000000-0000-7000-8000-00000000000a';
const BENCH = '00000000-0000-7000-9000-000000000001';
const ROW = '00000000-0000-7000-9000-000000000002';

const set = (
  localDate: string,
  exerciseId: string,
  loadKg: number,
  reps: number,
  sessionId = `s-${localDate}`,
): PerformedSetRow => ({
  sessionId,
  localDate,
  exerciseId,
  exerciseName: exerciseId === BENCH ? 'Supino reto' : 'Remada',
  muscleGroupKey: exerciseId === BENCH ? 'CHEST' : 'BACK',
  loadKg,
  reps,
  isExtra: false,
});

function setup(rows: PerformedSetRow[], now: string, timezone = 'America/Sao_Paulo') {
  const roster = {
    profileOf: (id: string) => Promise.resolve(id === ANA ? { id, name: 'Ana', timezone } : null),
    assertTrainerOwnsStudent: (_t: string, id: string) =>
      id === ANA ? Promise.resolve() : Promise.reject(new NotFoundError()),
    oneRmRules: () => Promise.resolve({ minExecutions: 3, windowDays: 28, maxReps: 10 }),
  } as unknown as StudentRoster;
  return new GetProgressQuery(
    new InMemoryPerformedSetsReader({ rows }),
    roster,
    new FixedClock(new Date(now)),
  );
}

// Semanas (segunda-feira) do teste: 26/10, 02/11, 09/11, 16/11.
const rows = [
  set('2026-10-20', BENCH, 70, 10),
  set('2026-10-27', BENCH, 75, 10),
  set('2026-10-29', ROW, 50, 12),
  set('2026-11-03', BENCH, 80, 8),
  set('2026-11-04', BENCH, 82.5, 5),
  set('2026-11-17', BENCH, 85, 6),
];

describe('evolução por semana', () => {
  it('volume soma por semana no fuso do aluno, com variação contra as 4 semanas anteriores', async () => {
    // Domingo 22/11 em São Paulo: a semana atual é a de 16/11.
    const view = await setup(rows, '2026-11-22T20:00:00Z').forStudent(ANA, {
      metric: 'VOLUME',
      period: '4W',
    });
    expect(view.points).toEqual([
      { weekStart: '2026-10-26', label: 'Sem 1', value: 750 + 600 },
      { weekStart: '2026-11-02', label: 'Sem 2', value: 640 + 412.5 },
      { weekStart: '2026-11-09', label: 'Sem 3', value: 0 },
      { weekStart: '2026-11-16', label: 'Sem 4', value: 510 },
    ]);
    // Período anterior só tem a semana de 19/10 (700 kg).
    expect(view.variationPercent).toBe(Math.round(((2912.5 - 700) / 700) * 1000) / 10);
    expect(view.cards.completedSessionsThisMonth).toBe(3);
    expect(view.availableExercises.map((e) => e.name)).toEqual(['Supino reto', 'Remada']);
  });

  it('carga é a maior da semana só do exercício escolhido; semana sem treino é null', async () => {
    const view = await setup(rows, '2026-11-22T20:00:00Z').forStudent(ANA, {
      metric: 'LOAD',
      period: '4W',
      exerciseId: BENCH,
    });
    expect(view.points.map((p) => p.value)).toEqual([75, 82.5, null, 85]);
  });

  it('virada do fuso: o mesmo instante já é segunda em Tóquio e começa outra semana', async () => {
    const instant = '2026-11-22T16:00:00Z';
    const saoPaulo = await setup(rows, instant).forStudent(ANA, { metric: 'VOLUME', period: '4W' });
    const tokyo = await setup(rows, instant, 'Asia/Tokyo').forStudent(ANA, {
      metric: 'VOLUME',
      period: '4W',
    });
    expect(saoPaulo.points.at(-1)?.weekStart).toBe('2026-11-16');
    expect(tokyo.points.at(-1)?.weekStart).toBe('2026-11-23');
  });

  it('ALL vai da primeira semana com dado até a atual', async () => {
    const view = await setup(rows, '2026-11-22T20:00:00Z').forStudent(ANA, {
      metric: 'VOLUME',
      period: 'ALL',
    });
    expect(view.points[0]?.weekStart).toBe('2026-10-19');
    expect(view.points).toHaveLength(5);
  });

  it('carga sem exercício é 422; sem histórico, variação null', async () => {
    const query = setup([], '2026-11-22T20:00:00Z');
    await expect(query.forStudent(ANA, { metric: 'LOAD', period: '4W' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    const empty = await query.forStudent(ANA, { metric: 'VOLUME', period: '4W' });
    expect(empty).toMatchObject({ variationPercent: null, availableExercises: [] });
    expect(empty.points.every((p) => p.value === 0)).toBe(true);
  });

  it('treinador só vê aluno vinculado', async () => {
    const query = setup(rows, '2026-11-22T20:00:00Z');
    await expect(
      query.forTrainer('t1', '00000000-0000-7000-8000-00000000000f', {
        metric: 'VOLUME',
        period: '4W',
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(
      (await query.forTrainer('t1', ANA, { metric: 'VOLUME', period: '4W' })).points,
    ).toHaveLength(4);
  });

  it('1RM: com 3 treinos nas últimas 4 semanas mostra o valor e a data-base; com menos, quantos faltam', async () => {
    const view = await setup(rows, '2026-11-22T20:00:00Z').forStudent(ANA, {
      metric: 'ONE_RM',
      period: '4W',
      exerciseId: BENCH,
    });
    // Supino nos dias 27/10, 03/11, 04/11 e 17/11: 4 execuções; maior Epley 85 × (1 + 6/30).
    expect(view.estimatedOneRepMax).toEqual({
      valueKg: 102,
      reason: null,
      basedOn: { localDate: '2026-11-17', loadKg: 85, reps: 6 },
      validExecutions: 4,
      requiredExecutions: 3,
      missingExecutions: 0,
    });
    expect(view.points.map((p) => p.value)).toEqual([100, 101.3, null, 102]);
    expect(view.cards.oneRm).toEqual([
      expect.objectContaining({ exerciseName: 'Supino reto', valueKg: 102 }),
      expect.objectContaining({
        exerciseName: 'Remada',
        valueKg: null,
        reason: 'INSUFFICIENT_DATA',
        // A remada foi de 12 repetições: acima do teto de 10, não conta.
        missingExecutions: 3,
      }),
    ]);
  });

  it('volume não traz 1RM do exercício', async () => {
    const view = await setup(rows, '2026-11-22T20:00:00Z').forStudent(ANA, {
      metric: 'VOLUME',
      period: '4W',
    });
    expect(view.estimatedOneRepMax).toBeNull();
  });
});
