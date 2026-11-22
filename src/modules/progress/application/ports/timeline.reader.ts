/** Sessão finalizada como aparece no feed do treinador. */
export interface TimelineRow {
  sessionId: string;
  studentId: string;
  workoutName: string;
  finishedAt: Date;
  /** Dia local do aluno em que a sessão começou (AAAA-MM-DD). */
  localDate: string;
  durationSeconds: number | null;
  volumeKg: number | null;
  rpe: number | null;
  hasSubstitutions: boolean;
  hasNotes: boolean;
}

/**
 * Leitura agregada sobre as tabelas de execution e prescription (exceção do ESTRUTURA.md para o
 * progress, por desempenho). Porta para testar o caso de uso sem banco.
 */
export interface TimelineReader {
  /** Finalizadas e não excluídas dos alunos, mais recentes primeiro, com uma a mais. */
  timeline(
    studentIds: string[],
    after: { finishedAt: Date; sessionId: string } | null,
    limit: number,
  ): Promise<TimelineRow[]>;
}

export const TIMELINE_READER = Symbol('TIMELINE_READER');
