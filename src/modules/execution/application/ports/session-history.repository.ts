import type { TransactionContext } from '../../../../platform/database/index.js';
import type { LocalDate } from '../../../../shared-kernel/types/index.js';
import type { ExecutedSession } from '../../domain/executed-session.js';

export interface PreviousSet {
  setNumber: number;
  loadKg: number;
  reps: number;
}

/** Leituras do histórico do aluno (sessões finalizadas e não excluídas). */
export interface SessionHistoryRepository {
  /** Mais recentes primeiro (início), filtrando pelo dia local; página com uma a mais. */
  listFinished(
    tx: TransactionContext,
    studentId: string,
    options: {
      from?: LocalDate;
      to?: LocalDate;
      after?: { startedAt: Date; id: string };
      limit: number;
    },
  ): Promise<ExecutedSession[]>;
  /** A última finalizada entre estas sessões prescritas (rotação da ficha). */
  lastFinishedOf(
    tx: TransactionContext,
    studentId: string,
    prescribedSessionIds: string[],
  ): Promise<ExecutedSession | null>;
  /** Dias locais com sessão finalizada no intervalo (inclusive). */
  trainedDays(
    tx: TransactionContext,
    studentId: string,
    from: LocalDate,
    to: LocalDate,
  ): Promise<LocalDate[]>;
  /** Ghost data: as séries da última sessão finalizada com cada exercício, na ordem. */
  previousSets(
    tx: TransactionContext,
    studentId: string,
    exerciseIds: string[],
  ): Promise<Map<string, PreviousSet[]>>;
}

export const SESSION_HISTORY_REPOSITORY = Symbol('SESSION_HISTORY_REPOSITORY');
