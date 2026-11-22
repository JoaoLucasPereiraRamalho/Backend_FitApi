import type { LocalDate } from '../../../shared-kernel/types/index.js';
import { DetectStreaksAtRiskUseCase } from '../application/detect-streaks-at-risk.use-case.js';
import { RecalculateStudentGamificationUseCase } from '../application/recalculate-student-gamification.use-case.js';
import { isQuietHour, streakAtRisk } from '../domain/streak-at-risk.js';
import { StreakAtRiskJob } from '../streak-at-risk.job.js';
import { fact, gamificationWorld, LISBON_STUDENT, STUDENT } from './in-memory-gamification.js';

describe('sequência em risco: regra', () => {
  // Semana de 16 a 22/11: segunda restam 7 dias, sexta 3, domingo 1.
  it.each([
    { caso: 'sexta, 2 de 5: faltam 3 e restam 3', hoje: '2026-11-20', treinos: 2, risco: true },
    { caso: 'quinta, 2 de 5: faltam 3 e restam 4', hoje: '2026-11-19', treinos: 2, risco: false },
    { caso: 'domingo, 4 de 5: último dia', hoje: '2026-11-22', treinos: 4, risco: true },
    { caso: 'sábado, 1 de 5: já não dá', hoje: '2026-11-21', treinos: 1, risco: false },
    { caso: 'meta batida', hoje: '2026-11-22', treinos: 5, risco: false },
    {
      caso: 'segunda sem treino: faltam 5, restam 7',
      hoje: '2026-11-16',
      treinos: 0,
      risco: false,
    },
    { caso: 'quarta sem treino: faltam 5, restam 5', hoje: '2026-11-18', treinos: 0, risco: true },
  ])('$caso', ({ hoje, treinos, risco }) => {
    expect(
      streakAtRisk({
        currentStreak: 3,
        trainedDays: treinos,
        goalDays: 5,
        today: hoje as LocalDate,
      }).atRisk,
    ).toBe(risco);
  });

  it('sem sequência ativa não há o que perder', () => {
    expect(
      streakAtRisk({
        currentStreak: 0,
        trainedDays: 2,
        goalDays: 5,
        today: '2026-11-20' as LocalDate,
      }),
    ).toEqual({ atRisk: false, missingDays: 3 });
  });

  it.each([
    { hora: 23, ok: true },
    { hora: 3, ok: true },
    { hora: 8, ok: false },
    { hora: 18, ok: false },
    { hora: 22, ok: true },
  ])('horário silencioso das 22 às 8: $hora h → $ok', ({ hora, ok }) => {
    expect(isQuietHour(hora, { startHour: 22, endHour: 8 })).toBe(ok);
  });
});

describe('job streak-at-risk', () => {
  // Sequência de 2 semanas (02 a 13/11) e só 2 treinos na semana de 16/11.
  function setup(now: Date) {
    const w = gamificationWorld(new Date('2026-11-18T15:00:00Z'));
    const recalculation = new RecalculateStudentGamificationUseCase(
      w.uow,
      w.store,
      w.facts,
      w.identity,
      w.outbox,
      w.clock,
    );
    const detect = new DetectStreaksAtRiskUseCase(w.uow, w.store, w.identity, w.outbox, w.clock);
    const days = ['02', '03', '04', '05', '06', '09', '10', '11', '12', '13', '16', '17'];
    return {
      ...w,
      detect,
      prepare: async (studentId = STUDENT) => {
        w.facts.add(studentId, ...days.map((d) => fact(`2026-11-${d}`)));
        await recalculation.execute(studentId);
        w.clock.set(now);
      },
      warnings: () => w.events.filter((event) => event.type === 'StreakAtRisk'),
    };
  }

  it('avisa às 18h do fuso do aluno, uma vez por dia', async () => {
    // Sexta 20/11, 18:10 em São Paulo.
    const w = setup(new Date('2026-11-20T21:10:00Z'));
    await w.prepare();

    expect(await w.detect.execute()).toBe(1);
    expect(await w.detect.execute()).toBe(0);

    expect(w.warnings().map((event) => event.payload)).toEqual([
      { studentId: STUDENT, weekStart: '2026-11-16', currentStreak: 2, missingDays: 3 },
    ]);
    expect(w.store.states.get(STUDENT)?.streakAtRiskNotifiedOn).toBe('2026-11-20');
  });

  it('antes das 18h locais não avisa (Lisboa já passou, São Paulo ainda não)', async () => {
    // Sexta 20/11, 18:10 em Lisboa = 15:10 em São Paulo.
    const w = setup(new Date('2026-11-20T18:10:00Z'));
    await w.prepare(STUDENT);
    await w.prepare(LISBON_STUDENT);

    expect(await w.detect.execute()).toBe(1);
    expect(w.warnings().map((event) => event.payload.studentId)).toEqual([LISBON_STUDENT]);
  });

  it('respeita o horário silencioso', async () => {
    // Sexta 20/11, 23:30 em São Paulo.
    const w = setup(new Date('2026-11-21T02:30:00Z'));
    await w.prepare();
    expect(await w.detect.execute()).toBe(0);
  });

  it('dias restantes maiores que os treinos que faltam: ainda não é risco', async () => {
    // Quinta 19/11, 18:30 em São Paulo: faltam 3 treinos e restam 4 dias.
    const w = setup(new Date('2026-11-19T21:30:00Z'));
    await w.prepare();
    expect(await w.detect.execute()).toBe(0);
  });

  it('o job roda de hora em hora', () => {
    const job = new StreakAtRiskJob({ execute: vi.fn() } as unknown as DetectStreaksAtRiskUseCase);
    expect([job.name, job.cron]).toEqual(['streak-at-risk', '0 * * * *']);
  });
});
