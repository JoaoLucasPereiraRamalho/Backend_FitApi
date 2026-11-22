import type { BadgeOrigin, SessionFact, WeekProgress } from '../model.js';

/** O que os critérios enxergam: só sessões que contam e semanas calculadas a partir delas. */
export interface BadgeFacts {
  /** Em ordem de fim (e id). */
  countedSessions: readonly SessionFact[];
  /** Em ordem de início da semana. */
  weeks: readonly WeekProgress[];
  currentStreak: number;
}

export type ProgressUnit = 'SESSIONS' | 'WEEKS' | 'KG';

export interface BadgeProgress {
  /** Nunca passa de `target`. */
  current: number;
  target: number;
  unit: ProgressUnit;
}

/**
 * Resultado de um critério. `origin` e `evidence` apontam o fato que atingiu o critério pela
 * primeira vez na linha do tempo (não na ordem de chegada), então são os mesmos em qualquer ordem.
 */
export interface BadgeEvaluation {
  reached: boolean;
  progress: BadgeProgress;
  origin: BadgeOrigin | null;
  evidence: Record<string, string | number>;
}

export const progress = (current: number, target: number, unit: ProgressUnit): BadgeProgress => ({
  current: Math.min(current, target),
  target,
  unit,
});

export const notReached = (
  current: number,
  target: number,
  unit: ProgressUnit,
): BadgeEvaluation => ({
  reached: false,
  progress: progress(current, target, unit),
  origin: null,
  evidence: {},
});

export const completedWeeksOf = (facts: BadgeFacts) => facts.weeks.filter((week) => week.completed);
