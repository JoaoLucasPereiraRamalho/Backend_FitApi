import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import { RecalculateStudentGamificationUseCase } from '../application/recalculate-student-gamification.use-case.js';
import { GamificationSessionHook } from '../application/session-finished.hook.js';
import { lateSyncOf } from '../domain/late-sync.js';
import { LateSyncRecalcJob } from '../late-sync-recalc.job.js';
import { fact, gamificationWorld, STUDENT } from './in-memory-gamification.js';

const d = (value: string) => value as LocalDate;

describe('sincronização tardia: regra', () => {
  it.each([
    { caso: 'recebida no mesmo dia', feita: '2026-11-18', recebida: '2026-11-18', r: 'ON_TIME' },
    {
      caso: 'recebida no domingo da mesma semana',
      feita: '2026-11-16',
      recebida: '2026-11-22',
      r: 'ON_TIME',
    },
    {
      caso: '3 dias depois, já na semana seguinte',
      feita: '2026-11-20',
      recebida: '2026-11-23',
      r: 'LATE_ACCEPTED',
    },
    {
      caso: 'exatamente 7 dias depois',
      feita: '2026-11-16',
      recebida: '2026-11-23',
      r: 'LATE_ACCEPTED',
    },
    { caso: '8 dias depois', feita: '2026-11-15', recebida: '2026-11-23', r: 'LATE_REJECTED' },
    { caso: '10 dias depois', feita: '2026-11-13', recebida: '2026-11-23', r: 'LATE_REJECTED' },
  ])('$caso', ({ feita, recebida, r }) => {
    expect(lateSyncOf({ localDate: d(feita), receivedLocalDate: d(recebida) }, 7)).toBe(r);
  });
});

describe('sincronização tardia no recálculo', () => {
  // Terça 24/11, 12:00 em São Paulo.
  function setup() {
    const w = gamificationWorld(new Date('2026-11-24T15:00:00Z'));
    const useCase = new RecalculateStudentGamificationUseCase(
      w.uow,
      w.store,
      w.facts,
      w.identity,
      w.outbox,
      w.clock,
    );
    return { ...w, useCase };
  }
  const week = (days: string[], receivedLocalDate?: string) =>
    days.map((day) =>
      fact(`2026-11-${day}`, receivedLocalDate ? { receivedLocalDate: d(receivedLocalDate) } : {}),
    );

  it('sessão de 3 dias atrás reabre a semana passada, conclui a meta e a sequência volta', async () => {
    const w = setup();
    w.facts.add(
      STUDENT,
      ...week(['09', '10', '11', '12', '13']),
      ...week(['16', '17', '18', '19']),
    );
    expect((await w.useCase.execute(STUDENT)).streak.current).toBe(0);

    const late = fact('2026-11-21', { receivedLocalDate: d('2026-11-24') });
    w.facts.add(STUDENT, late);
    const outcome = await w.useCase.execute(STUDENT);

    expect(outcome.evaluations.find((e) => e.sessionId === late.sessionId)).toEqual({
      sessionId: late.sessionId,
      counted: true,
      reason: null,
      lateSync: 'LATE_ACCEPTED',
    });
    expect(outcome.weeks.find((w2) => w2.weekStart === '2026-11-16')?.completed).toBe(true);
    expect(outcome.streak).toEqual({ current: 2, best: 2, completedWeeks: 2 });
  });

  it('sessão de 10 dias atrás fica registrada mas não muda a sequência', async () => {
    const w = setup();
    w.facts.add(
      STUDENT,
      ...week(['09', '10', '11', '12']),
      ...week(['16', '17', '18', '19', '20']),
    );
    const before = await w.useCase.execute(STUDENT);

    const late = fact('2026-11-13', { receivedLocalDate: d('2026-11-23') });
    w.facts.add(STUDENT, late);
    const after = await w.useCase.execute(STUDENT);

    expect(after.streak).toEqual(before.streak);
    expect(after.evaluations.find((e) => e.sessionId === late.sessionId)).toMatchObject({
      counted: false,
      reason: 'LATE_SYNC_WINDOW_EXPIRED',
      lateSync: 'LATE_REJECTED',
    });
    expect(w.store.days.get(STUDENT)?.get('2026-11-13')).toMatchObject({
      valid: false,
      reason: 'LATE_SYNC_WINDOW_EXPIRED',
    });
  });

  it('o resumo da sessão diz se a sincronização tardia foi aceita', async () => {
    const w = setup();
    const accepted = fact('2026-11-20', { receivedLocalDate: d('2026-11-24') });
    const rejected = fact('2026-11-12', { receivedLocalDate: d('2026-11-24') });
    const onTime = fact('2026-11-24');
    w.facts.add(STUDENT, accepted, rejected, onTime);
    const hook = new GamificationSessionHook(w.useCase);
    const lateOf = async (sessionId: string) =>
      (await hook.onSessionFinished({} as TransactionContext, { sessionId, studentId: STUDENT }))
        .lateAccepted;

    expect(await lateOf(accepted.sessionId)).toBe(true);
    expect(await lateOf(rejected.sessionId)).toBe(false);
    expect(await lateOf(onTime.sessionId)).toBeNull();
  });

  it('job late-sync-recalc recalcula no worker e publica a atualização', async () => {
    const w = setup();
    w.facts.add(STUDENT, fact('2026-11-20', { receivedLocalDate: d('2026-11-24') }));
    const job = new LateSyncRecalcJob(w.uow, w.useCase, w.outbox);

    await job.run({
      studentId: STUDENT,
      sessionId: '00000000-0000-7000-a000-0000000000ff',
      localDate: '2026-11-20',
    });

    expect(w.store.states.get(STUDENT)?.countedSessions).toBe(1);
    expect(w.events.at(-1)).toEqual({
      type: 'GamificationUpdated',
      payload: {
        studentId: STUDENT,
        reason: 'LATE_SYNC',
        weekStart: '2026-11-16',
        currentStreak: 0,
      },
    });
    await expect(job.run({ studentId: STUDENT })).rejects.toThrow();
  });
});
