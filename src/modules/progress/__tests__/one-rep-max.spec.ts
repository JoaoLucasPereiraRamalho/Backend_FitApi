import { estimate1RM, oneRepMax, type OneRmRules } from '../domain/one-rep-max.js';
import type { PerformedSet } from '../domain/performed-set.js';

const RULES: OneRmRules = { minExecutions: 3, windowDays: 28, maxReps: 10 };
const set = (sessionId: string, localDate: string, loadKg: number, reps: number): PerformedSet => ({
  sessionId,
  localDate,
  exerciseId: 'e1',
  loadKg,
  reps,
  isExtra: false,
});

describe('Epley', () => {
  it('valores conhecidos', () => {
    expect(estimate1RM(100, 10, 10)).toBe(133.3);
    expect(estimate1RM(80, 5, 10)).toBe(93.3);
    expect(estimate1RM(60, 3, 10)).toBe(66);
  });

  it('1 repetição é a própria carga; acima do teto, peso corporal ou inválida, null', () => {
    expect(estimate1RM(120, 1, 10)).toBe(120);
    expect(estimate1RM(50, 11, 10)).toBeNull();
    expect(estimate1RM(0, 8, 10)).toBeNull();
    expect(estimate1RM(-10, 5, 10)).toBeNull();
    expect(estimate1RM(50, 0, 10)).toBeNull();
  });
});

describe('RN03: base mínima', () => {
  const today = '2026-11-22';

  it('com menos de 3 execuções válidas nas últimas 4 semanas, null e quantas faltam', () => {
    const estimate = oneRepMax(
      [set('a', '2026-11-20', 80, 8), set('b', '2026-11-15', 80, 8), set('c', '2026-10-20', 80, 8)],
      today,
      RULES,
    );
    expect(estimate).toEqual({
      valueKg: null,
      reason: 'INSUFFICIENT_DATA',
      basedOn: null,
      validExecutions: 2,
      requiredExecutions: 3,
      missingExecutions: 1,
    });
  });

  it('séries acima de 10 repetições não contam como execução válida', () => {
    const estimate = oneRepMax(
      [
        set('a', '2026-11-20', 40, 15),
        set('b', '2026-11-15', 40, 12),
        set('c', '2026-11-10', 80, 8),
      ],
      today,
      RULES,
    );
    expect(estimate).toMatchObject({ valueKg: null, validExecutions: 1, missingExecutions: 2 });
  });

  it('com base suficiente, o maior Epley e a data-base', () => {
    const estimate = oneRepMax(
      [
        set('a', '2026-11-03', 80, 8),
        set('a', '2026-11-03', 85, 5),
        set('b', '2026-11-10', 90, 3),
        set('c', '2026-11-20', 82.5, 8),
        set('old', '2026-10-01', 200, 1),
      ],
      today,
      RULES,
    );
    expect(estimate).toEqual({
      valueKg: 104.5,
      reason: null,
      basedOn: { localDate: '2026-11-20', loadKg: 82.5, reps: 8 },
      validExecutions: 3,
      requiredExecutions: 3,
      missingExecutions: 0,
    });
  });

  it('a janela conta 28 dias até hoje (o 28º dia atrás já fica de fora)', () => {
    const sets = [
      set('a', '2026-10-26', 80, 5),
      set('b', '2026-11-01', 80, 5),
      set('c', '2026-11-22', 80, 5),
    ];
    expect(oneRepMax(sets, today, RULES).validExecutions).toBe(3);
    expect(
      oneRepMax([...sets.slice(1), set('x', '2026-10-25', 80, 5)], today, RULES).validExecutions,
    ).toBe(2);
  });
});
