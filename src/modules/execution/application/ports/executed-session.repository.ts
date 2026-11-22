import type { TransactionContext } from '../../../../platform/database/index.js';
import type { ExecutedSession } from '../../domain/executed-session.js';

/** Sessão executada inteira (itens marcados e séries). Porta para testar os casos de uso com fake. */
export interface ExecutedSessionRepository {
  /** Inclusive excluída (SESSION_DELETE), para o reenvio não virar DEFERRED. */
  findById(tx: TransactionContext, id: string): Promise<ExecutedSession | null>;
  /** A sessão IN_PROGRESS do aluno, travada até o fim da transação. */
  findInProgressForStudent(
    tx: TransactionContext,
    studentId: string,
  ): Promise<ExecutedSession | null>;
  /** Em andamento sem atividade desde `idleSince` (candidatas ao fechamento automático). */
  staleInProgress(
    tx: TransactionContext,
    idleSince: Date,
    limit: number,
  ): Promise<{ id: string; studentId: string }[]>;
  /** Sessão dona da série, se o id já existe (o id vem do aparelho). */
  sessionIdOfSet(tx: TransactionContext, setId: string): Promise<string | null>;
  /**
   * Grava a sessão. Outra IN_PROGRESS do mesmo aluno (índice parcial) vira
   * ActiveSessionExistsError.
   */
  save(tx: TransactionContext, session: ExecutedSession): Promise<void>;
  /** Grava o que a gamificação decidiu sobre a sessão (o save não mexe nessas colunas). */
  recordGamificationResult(
    tx: TransactionContext,
    sessionId: string,
    result: { counted: boolean; reason: string | null },
  ): Promise<void>;
}

export const EXECUTED_SESSION_REPOSITORY = Symbol('EXECUTED_SESSION_REPOSITORY');
