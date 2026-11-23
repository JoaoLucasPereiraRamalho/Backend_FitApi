import type { LocalDate } from '../../../shared-kernel/types/index.js';

/**
 * Fatos que a gamificação lê da execução: uma sessão finalizada e não excluída. Tudo o que a
 * gamificação decide (dia válido, semana, sequência, badges) sai só destes fatos (RNF06).
 */
export interface SessionFact {
  sessionId: string;
  /** Dia local em que a sessão começou, no fuso do aluno naquele momento (ERS 5.5). */
  localDate: LocalDate;
  finishedAt: Date;
  /**
   * Dia local (no fuso da sessão) em que o servidor recebeu a finalização. Com o dia da sessão,
   * decide a sincronização tardia; é um fato, então a ordem de chegada não muda o resultado.
   */
  receivedLocalDate: LocalDate;
  durationSeconds: number;
  completedSets: number;
  prescribedSets: number;
  volumeKg: number;
  /** Séries em exercícios base com badgeKey (RN10); as demais não entram nos badges de força. */
  strengthSets: StrengthSet[];
}

export interface StrengthSet {
  setId: string;
  exerciseBadgeKey: string;
  loadKg: number;
  reps: number;
  completedAt: Date;
}

/** Por que uma sessão não conta para a gamificação. */
export type NotCountedReason =
  | 'NO_PRESCRIBED_SETS'
  | 'LESS_THAN_50_PERCENT_SETS'
  | 'SHORTER_THAN_15_MINUTES'
  | 'LATE_SYNC_WINDOW_EXPIRED';

/** Chegada da sessão: na própria semana, depois dela dentro da janela, ou depois da janela. */
export type LateSync = 'ON_TIME' | 'LATE_ACCEPTED' | 'LATE_REJECTED';

export interface SessionEvaluation {
  sessionId: string;
  counted: boolean;
  reason: NotCountedReason | null;
  lateSync: LateSync;
}

/** Dia local com sessão finalizada; vale se ao menos uma sessão do dia conta (RN06). */
export interface TrainingDay {
  localDate: LocalDate;
  valid: boolean;
  sessionIds: string[];
  reason: NotCountedReason | null;
}

/** Semana de segunda a domingo (RN07). completedAt: quando a meta foi atingida. */
export interface WeekProgress {
  weekStart: LocalDate;
  weekEnd: LocalDate;
  trainedDays: LocalDate[];
  goalDays: number;
  completed: boolean;
  completedAt: Date | null;
}

/** Sequência de semanas concluídas (RN08). */
export interface Streak {
  current: number;
  best: number;
  completedWeeks: number;
}

export type BadgeCategory = 'CONSISTENCY' | 'VOLUME' | 'STRENGTH';

/** Critério do catálogo (tabela badges, coluna criterion). */
export type BadgeCriterion =
  | { type: 'SESSION_COUNT'; sessions: number }
  | { type: 'COMPLETED_WEEKS'; weeks: number }
  | { type: 'CONSECUTIVE_WEEKS'; weeks: number }
  | { type: 'TOTAL_VOLUME'; volumeKg: number }
  | { type: 'SESSION_VOLUME'; volumeKg: number }
  | { type: 'EXERCISE_LOAD'; exerciseBadgeKey: string; loadKg: number };

export interface BadgeDefinition {
  key: string;
  name: string;
  description: string;
  category: BadgeCategory;
  icon: string;
  criterion: BadgeCriterion;
  sortOrder: number;
}

/** De onde veio a conquista: a sessão ou a semana que fez o critério ser atingido. */
export type BadgeOrigin =
  { type: 'SESSION'; sessionId: string } | { type: 'WEEK'; weekStart: LocalDate };

/** Badge conquistado. Nunca é removido (RN09). */
export interface BadgeAward {
  badgeKey: string;
  unlockedAt: Date;
  origin: BadgeOrigin;
  evidence: Record<string, string | number>;
}
