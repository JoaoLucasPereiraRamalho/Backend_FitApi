/** Sequência e semana do aluno, decididas pela gamificação (só exibição no app). */
export interface GamificationSnapshot {
  currentStreak: number;
  bestStreak: number;
  completedWeeks: number;
  trainedDaysThisWeek: number;
  goalDays: number;
}

/**
 * O que o pull e o treino do dia juntam de módulos acima de execution (linking, notifications,
 * gamification), sem importá-los: a composição em app-ports.module.ts liga as consultas públicas.
 */
export interface PullSources {
  activeTrainerOf(studentId: string): Promise<string | null>;
  unreadNotifications(studentId: string): Promise<number>;
  gamificationOf(studentId: string): Promise<GamificationSnapshot>;
}

export const PULL_SOURCES = Symbol('PULL_SOURCES');
