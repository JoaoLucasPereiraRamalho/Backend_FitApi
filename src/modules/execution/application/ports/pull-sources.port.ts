/**
 * O que o pull junta de módulos acima de execution (linking, notifications), sem importá-los:
 * a composição em app-ports.module.ts liga as consultas públicas deles.
 */
export interface PullSources {
  activeTrainerOf(studentId: string): Promise<string | null>;
  unreadNotifications(studentId: string): Promise<number>;
}

export const PULL_SOURCES = Symbol('PULL_SOURCES');
