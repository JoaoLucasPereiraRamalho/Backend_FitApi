import type { PerformedSet } from '../../domain/performed-set.js';

export interface PerformedSetRow extends PerformedSet {
  exerciseName: string;
  muscleGroupKey: string;
}

/** Leitura agregada das séries executadas (sessões finalizadas e não excluídas) do aluno. */
export interface PerformedSetsReader {
  /** Séries a partir do dia local `from` (inclusive), com filtro opcional. */
  setsOf(
    studentId: string,
    from: string | null,
    filter: { exerciseId?: string; muscleGroup?: string },
  ): Promise<PerformedSetRow[]>;
  /** Exercícios que o aluno já fez, do mais recente ao mais antigo. */
  exercisesDone(studentId: string, limit: number): Promise<{ id: string; name: string }[]>;
  /** Sessões finalizadas entre os dias locais (inclusive). */
  finishedSessions(studentId: string, from: string, to: string): Promise<number>;
  /** Dia local da primeira série (para o período ALL). */
  firstDate(
    studentId: string,
    filter: { exerciseId?: string; muscleGroup?: string },
  ): Promise<string | null>;
}

export const PERFORMED_SETS_READER = Symbol('PERFORMED_SETS_READER');
