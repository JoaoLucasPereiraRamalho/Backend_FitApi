import { localDateOf } from '../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { weekCompleted, weekRange, weeksOf, type ValidDay } from '../domain/week.js';

const d = (value: string) => value as LocalDate;
const day = (localDate: string, countedAt = `${localDate}T21:00:00Z`): ValidDay => ({
  localDate: d(localDate),
  countedAt: new Date(countedAt),
});

describe('RN07: semana de segunda a domingo', () => {
  it.each([
    { caso: 'segunda é o início', data: '2026-11-16', inicio: '2026-11-16', fim: '2026-11-22' },
    { caso: 'domingo fecha a semana', data: '2026-11-22', inicio: '2026-11-16', fim: '2026-11-22' },
    { caso: 'virada de ano', data: '2027-01-01', inicio: '2026-12-28', fim: '2027-01-03' },
    { caso: 'ano bissexto', data: '2028-02-29', inicio: '2028-02-28', fim: '2028-03-05' },
  ])('$caso', ({ data, inicio, fim }) => {
    expect(weekRange(d(data))).toEqual({ weekStart: inicio, weekEnd: fim });
  });

  it('domingo 23:59 e segunda 00:00 no fuso do aluno caem em semanas diferentes', () => {
    const sunday = localDateOf(new Date('2026-11-23T02:59:00Z'), 'America/Sao_Paulo');
    const monday = localDateOf(new Date('2026-11-23T03:00:00Z'), 'America/Sao_Paulo');
    expect(weekRange(sunday).weekStart).toBe('2026-11-16');
    expect(weekRange(monday).weekStart).toBe('2026-11-23');
  });

  it('horário de verão: a meia-noite de Lisboa muda de deslocamento e a semana acompanha', () => {
    // 29/03/2026: Lisboa passa de UTC+0 para UTC+1. 23:30 UTC de domingo já é segunda 00:30.
    const beforeChange = localDateOf(new Date('2026-03-28T23:30:00Z'), 'Europe/Lisbon');
    const afterChange = localDateOf(new Date('2026-03-29T23:30:00Z'), 'Europe/Lisbon');
    expect(weekRange(beforeChange).weekStart).toBe('2026-03-23');
    expect(weekRange(afterChange).weekStart).toBe('2026-03-30');
  });

  it('aluno que muda de fuso: cada sessão fica no dia local de quando começou', () => {
    // O mesmo instante é domingo em São Paulo e segunda em Lisboa; vale o fuso daquela sessão.
    const instant = new Date('2026-11-23T01:00:00Z');
    expect(weekRange(localDateOf(instant, 'America/Sao_Paulo')).weekStart).toBe('2026-11-16');
    expect(weekRange(localDateOf(instant, 'Europe/Lisbon')).weekStart).toBe('2026-11-23');
  });
});

describe('RN07: semana concluída', () => {
  it.each([
    {
      caso: '5 dias distintos com meta 5',
      dias: ['16', '17', '18', '19', '20'],
      meta: 5,
      ok: true,
    },
    { caso: '4 dias com meta 5', dias: ['16', '17', '18', '19'], meta: 5, ok: false },
    {
      caso: 'dia repetido conta uma vez',
      dias: ['16', '16', '17', '18', '19'],
      meta: 5,
      ok: false,
    },
    { caso: 'meta 3 da configuração', dias: ['16', '18', '20'], meta: 3, ok: true },
    { caso: '7 dias', dias: ['16', '17', '18', '19', '20', '21', '22'], meta: 5, ok: true },
  ])('$caso', ({ dias, meta, ok }) => {
    expect(
      weekCompleted(
        dias.map((x) => d(`2026-11-${x}`)),
        meta,
      ),
    ).toBe(ok);
  });

  it('agrupa por semana, conta dias distintos e marca quando a meta foi atingida', () => {
    const weeks = weeksOf(
      [
        day('2026-11-09'),
        day('2026-11-16', '2026-11-16T12:00:00Z'),
        day('2026-11-16', '2026-11-16T09:00:00Z'),
        day('2026-11-17'),
        day('2026-11-18'),
        day('2026-11-20', '2026-11-20T22:00:00Z'),
        day('2026-11-19', '2026-11-19T10:00:00Z'),
        day('2026-11-22'),
      ],
      () => 5,
    );
    expect(weeks).toEqual([
      {
        weekStart: '2026-11-09',
        weekEnd: '2026-11-15',
        trainedDays: ['2026-11-09'],
        goalDays: 5,
        completed: false,
        completedAt: null,
      },
      {
        weekStart: '2026-11-16',
        weekEnd: '2026-11-22',
        trainedDays: [
          '2026-11-16',
          '2026-11-17',
          '2026-11-18',
          '2026-11-19',
          '2026-11-20',
          '2026-11-22',
        ],
        goalDays: 5,
        completed: true,
        // O quinto dia em ordem de quando passou a contar: sexta (20), às 22:00.
        completedAt: new Date('2026-11-20T22:00:00Z'),
      },
    ]);
  });

  it('cada semana usa a própria meta (mudar a configuração não reescreve o passado)', () => {
    const goals = new Map([['2026-11-09', 3]]);
    const weeks = weeksOf(
      ['2026-11-09', '2026-11-11', '2026-11-13', '2026-11-16', '2026-11-18', '2026-11-20'].map(
        (x) => day(x),
      ),
      (weekStart) => goals.get(weekStart) ?? 5,
    );
    expect(weeks.map((w) => [w.weekStart, w.goalDays, w.completed])).toEqual([
      ['2026-11-09', 3, true],
      ['2026-11-16', 5, false],
    ]);
  });
});
