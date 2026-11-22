import { addDays } from '../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { computeStreak } from '../domain/streak.js';

const TODAY = '2026-11-19' as LocalDate; // quinta; semana atual começa em 16/11
const CURRENT = '2026-11-16' as LocalDate;

/** Semana `offset` semanas antes da atual (0 = atual). */
const week = (offset: number, completed = true) => ({
  weekStart: addDays(CURRENT, -7 * offset),
  completed,
});

describe('RN08: sequência de semanas', () => {
  it.each([
    { caso: 'sem histórico', semanas: [], atual: 0, melhor: 0, total: 0 },
    {
      caso: 'semana atual em andamento não conta nem quebra',
      semanas: [week(3), week(2), week(1), week(0, false)],
      atual: 3,
      melhor: 3,
      total: 3,
    },
    {
      caso: 'semana atual sem linha (não treinou ainda) também não quebra',
      semanas: [week(2), week(1)],
      atual: 2,
      melhor: 2,
      total: 2,
    },
    {
      caso: 'semana atual concluída já conta',
      semanas: [week(2), week(1), week(0)],
      atual: 3,
      melhor: 3,
      total: 3,
    },
    {
      caso: 'semana passada fechada incompleta zera a atual',
      semanas: [week(4), week(3), week(2), week(1, false)],
      atual: 0,
      melhor: 3,
      total: 3,
    },
    {
      caso: 'semana passada sem treino nenhum também zera',
      semanas: [week(4), week(3), week(2)],
      atual: 0,
      melhor: 3,
      total: 3,
    },
    {
      caso: 'recomeço depois de quebra: o recorde fica',
      semanas: [week(6), week(5), week(4), week(3), week(2, false), week(1), week(0)],
      atual: 2,
      melhor: 4,
      total: 6,
    },
    {
      caso: 'só a semana atual concluída',
      semanas: [week(0)],
      atual: 1,
      melhor: 1,
      total: 1,
    },
  ])('$caso', ({ semanas, atual, melhor, total }) => {
    expect(computeStreak(semanas, TODAY)).toEqual({
      current: atual,
      best: melhor,
      completedWeeks: total,
    });
  });

  it('a ordem das semanas não importa', () => {
    const weeks = [week(1), week(5), week(0, false), week(3), week(2), week(4, false)];
    expect(computeStreak(weeks, TODAY)).toEqual(computeStreak([...weeks].reverse(), TODAY));
    expect(computeStreak(weeks, TODAY)).toEqual({ current: 3, best: 3, completedWeeks: 4 });
  });

  it('semanas consecutivas atravessam a virada do ano', () => {
    const weeks = ['2026-12-21', '2026-12-28', '2027-01-04'].map((weekStart) => ({
      weekStart: weekStart as LocalDate,
      completed: true,
    }));
    expect(computeStreak(weeks, '2027-01-06' as LocalDate)).toEqual({
      current: 3,
      best: 3,
      completedWeeks: 3,
    });
  });

  it('no domingo a semana ainda está em andamento; na segunda ela já fechou', () => {
    const weeks = [week(1), week(0, false)];
    expect(computeStreak(weeks, '2026-11-22' as LocalDate).current).toBe(1);
    expect(computeStreak(weeks, '2026-11-23' as LocalDate).current).toBe(0);
  });
});
