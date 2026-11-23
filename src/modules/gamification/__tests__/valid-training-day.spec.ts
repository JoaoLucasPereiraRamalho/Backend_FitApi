import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type { SessionFact } from '../domain/model.js';
import {
  evaluateSession,
  isValidTrainingDay,
  trainingDaysOf,
  type ValidDayRules,
} from '../domain/valid-training-day.js';

const RULES: ValidDayRules = { minCompletedSetsPercent: 50, minDurationMinutes: 15 };

let n = 0;
const session = (overrides: Partial<SessionFact> = {}): SessionFact => ({
  sessionId: `s-${String(++n).padStart(3, '0')}`,
  localDate: '2026-11-16' as LocalDate,
  finishedAt: new Date('2026-11-16T21:00:00Z'),
  receivedLocalDate: '2026-11-16' as LocalDate,
  durationSeconds: 45 * 60,
  completedSets: 20,
  prescribedSets: 20,
  volumeKg: 5000,
  strengthSets: [],
  ...overrides,
});

describe('RN06: sessão conta para o dia de treino', () => {
  it.each([
    { caso: 'exatamente 50% das séries', completed: 10, prescribed: 20, minutes: 40, reason: null },
    {
      caso: '49% das séries',
      completed: 49,
      prescribed: 100,
      minutes: 40,
      reason: 'LESS_THAN_50_PERCENT_SETS',
    },
    {
      caso: 'metade de número ímpar arredonda para cima (3 de 7)',
      completed: 3,
      prescribed: 7,
      minutes: 40,
      reason: 'LESS_THAN_50_PERCENT_SETS',
    },
    { caso: '4 de 7 séries', completed: 4, prescribed: 7, minutes: 40, reason: null },
    { caso: 'exatamente 15 minutos', completed: 20, prescribed: 20, minutes: 15, reason: null },
    {
      caso: '14:59',
      completed: 20,
      prescribed: 20,
      minutes: 14 + 59 / 60,
      reason: 'SHORTER_THAN_15_MINUTES',
    },
    {
      caso: 'sem séries e curta: o motivo é o das séries',
      completed: 0,
      prescribed: 20,
      minutes: 5,
      reason: 'LESS_THAN_50_PERCENT_SETS',
    },
    {
      caso: 'séries além do prescrito não passam de 100%',
      completed: 30,
      prescribed: 20,
      minutes: 40,
      reason: null,
    },
    {
      caso: 'sessão prescrita sem séries',
      completed: 4,
      prescribed: 0,
      minutes: 40,
      reason: 'NO_PRESCRIBED_SETS',
    },
  ])('$caso', ({ completed, prescribed, minutes, reason }) => {
    const evaluation = evaluateSession(
      session({
        completedSets: completed,
        prescribedSets: prescribed,
        durationSeconds: Math.round(minutes * 60),
      }),
      RULES,
    );
    expect(evaluation).toMatchObject({ counted: reason === null, reason });
  });

  it('usa os limites da configuração, não 50% e 15 min fixos', () => {
    const strict = { minCompletedSetsPercent: 80, minDurationMinutes: 30 };
    expect(
      evaluateSession(session({ completedSets: 15, durationSeconds: 40 * 60 }), strict),
    ).toMatchObject({ counted: false, reason: 'LESS_THAN_50_PERCENT_SETS' });
    expect(
      evaluateSession(session({ completedSets: 16, durationSeconds: 29 * 60 }), strict),
    ).toMatchObject({ counted: false, reason: 'SHORTER_THAN_15_MINUTES' });
  });
});

describe('sincronização tardia na avaliação', () => {
  it('sessão recebida depois da janela não conta, seja qual for a duração', () => {
    expect(evaluateSession(session(), RULES, 'LATE_REJECTED')).toEqual(
      expect.objectContaining({ counted: false, reason: 'LATE_SYNC_WINDOW_EXPIRED' }),
    );
    expect(evaluateSession(session(), RULES, 'LATE_ACCEPTED')).toEqual(
      expect.objectContaining({ counted: true, reason: null, lateSync: 'LATE_ACCEPTED' }),
    );
  });
});

describe('RN06: dia de treino válido', () => {
  const day = '2026-11-16' as LocalDate;

  it('dois treinos no mesmo dia: basta um contar, e o dia conta uma vez só', () => {
    const short = session({ durationSeconds: 10 * 60 });
    const full = session();
    expect(isValidTrainingDay(day, [short, full], RULES)).toEqual({
      localDate: day,
      valid: true,
      sessionIds: [short.sessionId, full.sessionId].sort(),
      reason: null,
    });
    expect(trainingDaysOf([short, full], RULES)).toHaveLength(1);
  });

  it('dois treinos curtos não se somam para fechar os 15 minutos', () => {
    const a = session({ durationSeconds: 8 * 60 });
    const b = session({ durationSeconds: 8 * 60 });
    expect(isValidTrainingDay(day, [a, b], RULES)).toMatchObject({
      valid: false,
      reason: 'SHORTER_THAN_15_MINUTES',
    });
  });

  it('dia que não vale mostra o motivo mais perto de contar', () => {
    const fewSets = session({ completedSets: 2 });
    const tooShort = session({ durationSeconds: 60 });
    expect(isValidTrainingDay(day, [fewSets, tooShort], RULES).reason).toBe(
      'SHORTER_THAN_15_MINUTES',
    );
  });

  it('agrupa por dia local e ordena por data', () => {
    const days = trainingDaysOf(
      [
        session({ localDate: '2026-11-18' as LocalDate }),
        session({ localDate: '2026-11-16' as LocalDate, prescribedSets: 0 }),
        session({ localDate: '2026-11-18' as LocalDate }),
      ],
      RULES,
    );
    expect(days.map((d) => [d.localDate, d.valid, d.sessionIds.length])).toEqual([
      ['2026-11-16', false, 1],
      ['2026-11-18', true, 2],
    ]);
  });
});
