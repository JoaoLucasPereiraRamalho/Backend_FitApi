import type {
  LateSync,
  NotCountedReason,
  SessionEvaluation,
  SessionFact,
  TrainingDay,
} from './model.js';

/** Limites da RN06, lidos de system_settings. */
export interface ValidDayRules {
  /** validDayMinCompletedSetsPercent (padrão 50). */
  minCompletedSetsPercent: number;
  /** validDayMinDurationMinutes (padrão 15). */
  minDurationMinutes: number;
}

type EvaluatedFields = Pick<
  SessionFact,
  'sessionId' | 'completedSets' | 'prescribedSets' | 'durationSeconds'
>;

/**
 * RN06 para uma sessão: ao menos `minCompletedSetsPercent` das séries prescritas e
 * `minDurationMinutes` de duração (os dois limites inclusivos).
 *
 * Como as séries entram (ERS 5.1): `completedSets` são as séries registradas sem as extras; a série
 * feita no exercício substituto conta para o item prescrito, e o item pulado entra só nas
 * prescritas. Série além do prescrito não compensa outro item, por isso o total é limitado às
 * prescritas. Sessão prescrita sem séries não tem base para o percentual e não conta.
 */
export function evaluateSession(
  session: EvaluatedFields,
  rules: ValidDayRules,
  lateSync: LateSync = 'ON_TIME',
): SessionEvaluation {
  const verdict = (reason: NotCountedReason | null): SessionEvaluation => ({
    sessionId: session.sessionId,
    counted: reason === null,
    reason,
    lateSync,
  });
  if (lateSync === 'LATE_REJECTED') return verdict('LATE_SYNC_WINDOW_EXPIRED');
  if (session.prescribedSets <= 0) return verdict('NO_PRESCRIBED_SETS');
  const completed = Math.min(session.completedSets, session.prescribedSets);
  // Inteiros dos dois lados: 50% de 7 séries exige 4 (3,5 arredondado para cima), sem erro de vírgula.
  if (completed * 100 < session.prescribedSets * rules.minCompletedSetsPercent) {
    return verdict('LESS_THAN_50_PERCENT_SETS');
  }
  if (session.durationSeconds < rules.minDurationMinutes * 60) {
    return verdict('SHORTER_THAN_15_MINUTES');
  }
  return verdict(null);
}

/** Motivo mais perto de contar primeiro: é o que o aluno vê quando o dia não vale. */
const REASON_ORDER: readonly NotCountedReason[] = [
  'SHORTER_THAN_15_MINUTES',
  'LESS_THAN_50_PERCENT_SETS',
  'NO_PRESCRIBED_SETS',
  'LATE_SYNC_WINDOW_EXPIRED',
];

/**
 * O dia local vale se ao menos uma das sessões dele conta. Vários treinos no mesmo dia contam como
 * um dia só, e treinos curtos não se somam para fechar a regra.
 */
export function isValidTrainingDay(
  localDate: TrainingDay['localDate'],
  sessions: readonly EvaluatedFields[],
  rules: ValidDayRules,
  lateSyncOf: (sessionId: string) => LateSync = () => 'ON_TIME',
): TrainingDay {
  const evaluations = sessions.map((session) =>
    evaluateSession(session, rules, lateSyncOf(session.sessionId)),
  );
  const valid = evaluations.some((evaluation) => evaluation.counted);
  const reasons = evaluations.flatMap((evaluation) =>
    evaluation.reason ? [evaluation.reason] : [],
  );
  return {
    localDate,
    valid,
    sessionIds: sessions.map((session) => session.sessionId).sort(),
    reason: valid ? null : (REASON_ORDER.find((reason) => reasons.includes(reason)) ?? null),
  };
}

/** Um TrainingDay por dia local com sessão, em ordem de data. */
export function trainingDaysOf(
  sessions: readonly SessionFact[],
  rules: ValidDayRules,
  lateSyncOf?: (sessionId: string) => LateSync,
): TrainingDay[] {
  const byDay = new Map<string, SessionFact[]>();
  for (const session of sessions) {
    byDay.set(session.localDate, [...(byDay.get(session.localDate) ?? []), session]);
  }
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, daySessions]) =>
      isValidTrainingDay(daySessions[0]!.localDate, daySessions, rules, lateSyncOf),
    );
}
