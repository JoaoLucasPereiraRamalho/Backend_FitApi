export interface RecentSessionRow {
  sessionId: string;
  studentId: string;
  /** Dia local do aluno em que começou. */
  localDate: string;
  finishedAt: Date;
  rpe: number | null;
}

/** Leituras agregadas do painel (uma consulta por tipo, nunca uma por aluno). */
export interface DashboardReader {
  /** Sessões finalizadas desde o instante, mais recentes primeiro. */
  recentSessions(studentIds: string[], since: Date): Promise<RecentSessionRow[]>;
}

export const DASHBOARD_READER = Symbol('DASHBOARD_READER');
