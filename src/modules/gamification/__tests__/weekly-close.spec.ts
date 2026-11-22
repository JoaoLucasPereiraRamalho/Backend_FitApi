import { CloseWeeksUseCase } from '../application/close-weeks.use-case.js';
import { RecalculateStudentGamificationUseCase } from '../application/recalculate-student-gamification.use-case.js';
import { WeeklyCloseJob } from '../weekly-close.job.js';
import { fact, gamificationWorld, LISBON_STUDENT, STUDENT } from './in-memory-gamification.js';

// Sexta 20/11, durante a semana de 16 a 22/11.
const DURING_WEEK = new Date('2026-11-20T15:00:00Z');
// Segunda 00:30 em Lisboa (UTC+0) e ainda domingo 21:30 em São Paulo (UTC-3).
const LISBON_MONDAY = new Date('2026-11-23T00:30:00Z');
// Segunda 00:30 em São Paulo.
const SAO_PAULO_MONDAY = new Date('2026-11-23T03:30:00Z');

function setup() {
  const w = gamificationWorld(DURING_WEEK);
  const recalculation = new RecalculateStudentGamificationUseCase(
    w.uow,
    w.store,
    w.facts,
    w.identity,
    w.outbox,
    w.clock,
  );
  const close = new CloseWeeksUseCase(w.uow, w.store, recalculation, w.identity, w.outbox, w.clock);
  const closedAt = (studentId: string, weekStart: string) =>
    w.store.weeks.get(studentId)?.get(weekStart)?.closedAt ?? null;
  const weekClosed = () => w.events.filter((event) => event.type === 'WeekClosed');
  return { ...w, recalculation, close, closedAt, weekClosed };
}

const week = (days: string[]) => days.map((day) => fact(`2026-11-${day}`));

describe('weekly-close: fechamento semanal por fuso', () => {
  it('fecha primeiro em Lisboa e só depois em São Paulo, cada um na sua segunda-feira', async () => {
    const w = setup();
    w.facts.add(STUDENT, ...week(['16', '17', '18', '19', '20']));
    w.facts.add(LISBON_STUDENT, ...week(['16', '17', '18']));
    await w.recalculation.execute(STUDENT);
    await w.recalculation.execute(LISBON_STUDENT);

    w.clock.set(LISBON_MONDAY);
    expect(await w.close.execute()).toBe(1);
    expect(w.closedAt(LISBON_STUDENT, '2026-11-16')).toEqual(LISBON_MONDAY);
    expect(w.closedAt(STUDENT, '2026-11-16')).toBeNull();

    w.clock.set(SAO_PAULO_MONDAY);
    expect(await w.close.execute()).toBe(1);
    expect(w.closedAt(STUDENT, '2026-11-16')).toEqual(SAO_PAULO_MONDAY);

    expect(w.weekClosed().map((event) => event.payload)).toEqual([
      {
        studentId: LISBON_STUDENT,
        weekStart: '2026-11-16',
        completed: false,
        currentStreak: 0,
        brokenStreak: 0,
      },
      {
        studentId: STUDENT,
        weekStart: '2026-11-16',
        completed: true,
        currentStreak: 1,
        brokenStreak: 0,
      },
    ]);
  });

  it('fechar duas vezes não muda nada', async () => {
    const w = setup();
    w.facts.add(STUDENT, ...week(['16', '17']));
    await w.recalculation.execute(STUDENT);
    w.clock.set(SAO_PAULO_MONDAY);

    await w.close.execute();
    const snapshot = structuredClone({ weeks: w.store.weeks, states: w.store.states });
    w.clock.set(new Date('2026-11-23T04:05:00Z'));
    expect(await w.close.execute()).toBe(0);

    expect({ weeks: w.store.weeks, states: w.store.states }).toEqual(snapshot);
    expect(w.weekClosed()).toHaveLength(1);
  });

  it('semana sem treino também fecha e a sequência perdida vai no marco', async () => {
    const w = setup();
    w.clock.set(new Date('2026-11-13T15:00:00Z'));
    w.facts.add(
      STUDENT,
      ...week(['02', '03', '04', '05', '06']),
      ...week(['09', '10', '11', '12', '13']),
    );
    await w.recalculation.execute(STUDENT);
    w.clock.set(new Date('2026-11-16T03:30:00Z'));
    await w.close.execute();
    expect(w.store.states.get(STUDENT)?.currentStreak).toBe(2);

    // Semana de 16 a 22/11 sem nenhum treino.
    w.clock.set(SAO_PAULO_MONDAY);
    await w.close.execute();

    expect(w.store.weeks.get(STUDENT)?.get('2026-11-16')).toMatchObject({
      trainedDays: 0,
      closedAt: SAO_PAULO_MONDAY,
    });
    expect(w.store.states.get(STUDENT)).toMatchObject({
      currentStreak: 0,
      bestStreak: 2,
      closedThrough: '2026-11-16',
    });
    expect(w.weekClosed().at(-1)?.payload).toMatchObject({
      weekStart: '2026-11-16',
      completed: false,
      brokenStreak: 2,
    });
  });

  it('worker parado por semanas: fecha as que ficaram para trás de uma vez', async () => {
    const w = setup();
    w.clock.set(new Date('2026-11-04T15:00:00Z'));
    w.facts.add(STUDENT, fact('2026-11-04'));
    await w.recalculation.execute(STUDENT);

    w.clock.set(SAO_PAULO_MONDAY);
    await w.close.execute();

    expect([...(w.store.weeks.get(STUDENT)?.keys() ?? [])].sort()).toEqual([
      '2026-11-02',
      '2026-11-09',
      '2026-11-16',
    ]);
    expect(w.closedAt(STUDENT, '2026-11-09')).toEqual(SAO_PAULO_MONDAY);
  });

  it('o job roda de hora em hora', () => {
    const job = new WeeklyCloseJob({ execute: vi.fn() } as unknown as CloseWeeksUseCase);
    expect([job.name, job.cron]).toEqual(['weekly-close', '5 * * * *']);
  });
});
