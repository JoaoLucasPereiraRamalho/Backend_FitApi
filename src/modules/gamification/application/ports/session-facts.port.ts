import type { TransactionContext } from '../../../../platform/database/index.js';
import type { LocalDate } from '../../../../shared-kernel/types/index.js';
import type { SessionFact } from '../../domain/model.js';

/** Sessões finalizadas do aluno (lidas de execution), em ordem de fim. */
export interface SessionFactsSource {
  factsOf(
    tx: TransactionContext,
    studentId: string,
    range?: { from: LocalDate; to: LocalDate },
  ): Promise<SessionFact[]>;
  /** Página de alunos com sessão finalizada, em ordem de id (backfill). */
  studentsWithSessions(after: string | null, limit: number): Promise<string[]>;
}

export const SESSION_FACTS_SOURCE = Symbol('SESSION_FACTS_SOURCE');
