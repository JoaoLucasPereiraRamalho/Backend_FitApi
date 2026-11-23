/** Eventos que a gamificação publica pelo outbox: só ids e fatos. */
export const BADGE_UNLOCKED = 'BadgeUnlocked';

export interface BadgeUnlockedPayload {
  [key: string]: string;
  studentId: string;
  badgeKey: string;
  badgeName: string;
  unlockedAt: string;
}

/** O worker fechou a semana do aluno (domingo já passou no fuso dele). */
export const WEEK_CLOSED = 'WeekClosed';

export interface WeekClosedPayload {
  [key: string]: string | number | boolean;
  studentId: string;
  weekStart: string;
  completed: boolean;
  currentStreak: number;
  /** Sequência que acabou de ser perdida (0 quando a semana foi concluída ou não havia sequência). */
  brokenStreak: number;
}

/** Sequência ativa em risco nesta semana (no máximo um aviso por dia). */
export const STREAK_AT_RISK = 'StreakAtRisk';

export interface StreakAtRiskPayload {
  [key: string]: string | number;
  studentId: string;
  weekStart: string;
  currentStreak: number;
  missingDays: number;
}

/**
 * O worker recalculou semanas antigas do aluno (sincronização tardia). Os clientes recarregam o
 * estado (evento de WebSocket gamification.updated, Sprint 8).
 */
export const GAMIFICATION_UPDATED = 'GamificationUpdated';

export interface GamificationUpdatedPayload {
  [key: string]: string | number;
  studentId: string;
  reason: 'LATE_SYNC';
  weekStart: string;
  currentStreak: number;
}
