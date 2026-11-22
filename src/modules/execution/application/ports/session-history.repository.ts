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

/** Mudança de uma sessão do aluno, para o app conferir o que tem guardado (pull). */
export interface SessionChange {
  sessionId: string;
  status: 'IN_PROGRESS' | 'FINISHED';
  closedBy: 'STUDENT' | 'SYSTEM' | null;
  finishedAt: Date | null;
  deleted: boolean;
  updatedAt: Date;
}

export interface SessionChangesRepository {
  /** Mudanças depois de `after` e até `until`, em ordem (updatedAt, id), com uma a mais. */
  changesSince(
    tx: TransactionContext,
    studentId: string,
    after: { updatedAt: Date; id: string } | null,
    until: Date,
    limit: number,
  ): Promise<SessionChange[]>;
  /** A posição da última mudança até `until` (ponto de partida do primeiro pull). */
  latestChange(
    tx: TransactionContext,
    studentId: string,
    until: Date,
  ): Promise<{ updatedAt: Date; id: string } | null>;
}

/** Atividade de treino de cada aluno, para o status da carteira. */
export interface WorkoutActivity {
  lastWorkoutAt: Date | null;
  /** Última sessão com RPE ≥ `minRpe` desde o instante pedido. */
  lastHighRpeAt: Date | null;
}

export interface WorkoutActivityRepository {
  activityOf(
    tx: TransactionContext,
    studentIds: string[],
    highRpe: { minRpe: number; since: Date },
  ): Promise<Map<string, WorkoutActivity>>;
}

export const SESSION_HISTORY_REPOSITORY = Symbol('SESSION_HISTORY_REPOSITORY');
