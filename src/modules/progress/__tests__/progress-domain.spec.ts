import {
  bestSet,
  isValidSet,
  maxLoadByDate,
  volumeByDate,
  volumeKg,
  type PerformedSet,
} from '../domain/performed-set.js';
import { variationPercent, weeklySeries } from '../domain/weekly-series.js';

const set = (localDate: string, loadKg: number, reps: number, isExtra = false): PerformedSet => ({
  sessionId: 's',
  localDate,
  exerciseId: 'e',
  loadKg,
  reps,
  isExtra,
});

describe('volume e melhor série', () => {
  it('volume soma carga × repetições, extras inclusive; peso corporal soma 0', () => {
    expect(volumeKg([set('d', 87.5, 10), set('d', 80, 8, true), set('d', 0, 20)])).toBe(1515);
    expect(volumeKg([])).toBe(0);
  });

  it('séries inválidas são ignoradas, nunca corrigidas', () => {
    expect(isValidSet({ loadKg: -5, reps: 10 })).toBe(false);
    expect(isValidSet({ loadKg: 50, reps: 0 })).toBe(false);
    expect(isValidSet({ loadKg: Number.NaN, reps: 5 })).toBe(false);
    expect(volumeKg([set('d', 50, 10), set('d', -5, 10), set('d', 50, 0)])).toBe(500);
  });

  it('melhor série: maior carga; empate, mais repetições; só peso corporal, mais repetições', () => {
    expect(bestSet([set('d', 80, 10), set('d', 90, 3), set('d', 90, 5)])).toMatchObject({
      loadKg: 90,
      reps: 5,
    });
    expect(bestSet([set('d', 0, 12), set('d', 0, 20)])).toMatchObject({ loadKg: 0, reps: 20 });
    expect(bestSet([set('d', 10, 0)])).toBeNull();
  });

  it('carga máxima e volume por dia local, em ordem', () => {
    const sets = [set('2026-11-12', 80, 10), set('2026-11-10', 70, 10), set('2026-11-12', 85, 5)];
    expect(maxLoadByDate(sets)).toEqual([
      { localDate: '2026-11-10', value: 70 },
      { localDate: '2026-11-12', value: 85 },
    ]);
    expect(volumeByDate(sets)).toEqual([
      { localDate: '2026-11-10', value: 700 },
      { localDate: '2026-11-12', value: 1225 },
    ]);
  });
});

describe('série semanal', () => {
  const weeks = ['2026-11-02', '2026-11-09', '2026-11-16'];
  // Segunda-feira da semana de cada dia do teste.
  const weekOf = (d: string) =>
    d < '2026-11-09' ? weeks[0]! : d < '2026-11-16' ? weeks[1]! : weeks[2]!;

  it('volume soma por semana (sem treino é 0); carga é o máximo (sem dado é null)', () => {
    const daily = [
      { localDate: '2026-11-03', value: 100 },
      { localDate: '2026-11-05', value: 50 },
      { localDate: '2026-11-17', value: 80 },
    ];
    expect(weeklySeries(daily, weeks, weekOf, 'SUM').map((p) => p.value)).toEqual([150, 0, 80]);
    expect(weeklySeries(daily, weeks, weekOf, 'MAX')).toEqual([
      { weekStart: '2026-11-02', label: 'Sem 1', value: 100 },
      { weekStart: '2026-11-09', label: 'Sem 2', value: null },
      { weekStart: '2026-11-16', label: 'Sem 3', value: 80 },
    ]);
  });

  it('variação contra o período anterior; sem anterior, null', () => {
    expect(variationPercent([100, 125], [100, 100], 'SUM')).toBe(12.5);
    expect(variationPercent([90, null], [80], 'MAX')).toBe(12.5);
    expect(variationPercent([100], [null], 'MAX')).toBeNull();
    expect(variationPercent([100], [0, 0], 'SUM')).toBeNull();
  });
});
