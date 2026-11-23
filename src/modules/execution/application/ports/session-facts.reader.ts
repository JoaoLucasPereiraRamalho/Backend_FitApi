import type { TransactionContext } from '../../../../platform/database/index.js';
import type { LocalDate } from '../../../../shared-kernel/types/index.js';

/** Sessão finalizada e não excluída, como fato para quem decide as consequências (gamificação). */
export interface FinishedSessionRow {
  sessionId: string;
  localDate: LocalDate;
  timezone: string;
  finishedAt: Date;
  /** Quando o servidor recebeu a finalização. */
  receivedAt: Date;
  durationSeconds: number;
  completedSets: number;
  prescribedSets: number;
  volumeKg: number;
  sets: { setId: string; exerciseId: string; loadKg: number; reps: number; completedAt: Date }[];
}

export interface SessionFactsReader {
  /** Em ordem de fim (e id); `range` filtra pelo dia local. */
  finishedOf(
    tx: TransactionContext,
    studentId: string,
    range?: { from: LocalDate; to: LocalDate },
  ): Promise<FinishedSessionRow[]>;
  /** Alunos com ao menos uma sessão finalizada, em ordem de id, depois de `after`. */
  studentsWithFinished(
    tx: TransactionContext,
    after: string | null,
    limit: number,
  ): Promise<string[]>;
}

export const SESSION_FACTS_READER = Symbol('SESSION_FACTS_READER');
