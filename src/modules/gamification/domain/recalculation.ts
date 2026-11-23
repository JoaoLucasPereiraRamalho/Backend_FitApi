import type { LocalDate } from '../../../shared-kernel/types/index.js';
import type { SessionEvaluation, SessionFact, Streak, TrainingDay, WeekProgress } from './model.js';
import { lateSyncOf } from './late-sync.js';
import { computeStreak } from './streak.js';
import { evaluateSession, trainingDaysOf, type ValidDayRules } from './valid-training-day.js';
import { weeksOf, type ValidDay } from './week.js';

export interface RecalculationInput {
  sessions: readonly SessionFact[];
  /** Hoje no fuso atual do aluno (vem do Clock, nunca do relógio do sistema). */
  today: LocalDate;
  rules: ValidDayRules;
  /** lateSyncWindowDays: até quantos dias depois uma sessão recebida tarde ainda conta. */
  lateSyncWindowDays: number;
  /** Meta de cada semana: a gravada quando ela começou ou, para semana nova, a vigente. */
  goalOf: (weekStart: LocalDate) => number;
}

export interface RecalculationResult {
  evaluations: SessionEvaluation[];
  days: TrainingDay[];
  weeks: WeekProgress[];
  streak: Streak;
  /** Sessões que contam para a gamificação, em ordem de fim (base dos badges). */
  countedSessions: SessionFact[];
}

const byFinish = (a: SessionFact, b: SessionFact) =>
  a.finishedAt.getTime() - b.finishedAt.getTime() || a.sessionId.localeCompare(b.sessionId);

/**
 * Estado completo da gamificação a partir dos fatos: dias válidos (RN06), semanas (RN07) e
 * sequência (RN08). Só depende das sessões, da configuração e de hoje; a ordem em que as sessões
 * chegaram ao servidor não muda nada (RNF06).
 */
export function recalculate(input: RecalculationInput): RecalculationResult {
  const sessions = [...input.sessions].sort(byFinish);
  const late = new Map(
    sessions.map((session) => [session.sessionId, lateSyncOf(session, input.lateSyncWindowDays)]),
  );
  const lateOf = (sessionId: string) => late.get(sessionId) ?? 'ON_TIME';
  const evaluations = sessions.map((session) =>
    evaluateSession(session, input.rules, lateOf(session.sessionId)),
  );
  const counted = new Set(evaluations.filter((e) => e.counted).map((e) => e.sessionId));
  const countedSessions = sessions.filter((session) => counted.has(session.sessionId));

  const validDays: ValidDay[] = countedSessions.map((session) => ({
    localDate: session.localDate,
    countedAt: session.finishedAt,
  }));
  const weeks = weeksOf(validDays, input.goalOf);

  return {
    evaluations,
    days: trainingDaysOf(sessions, input.rules, lateOf),
    weeks,
    streak: computeStreak(weeks, input.today),
    countedSessions,
  };
}
