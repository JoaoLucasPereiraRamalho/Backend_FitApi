/**
 * Portas que a biblioteca usa de módulos acima dela na hierarquia. As implementações são ligadas
 * em app-ports.module.ts, na composição do processo.
 */

/** Treinador com vínculo ativo do aluno (linking), ou `null` para aluno autônomo. */
export interface StudentTrainerLookup {
  activeTrainerOf(studentId: string): Promise<string | null>;
}

export const STUDENT_TRAINER_LOOKUP = Symbol('STUDENT_TRAINER_LOOKUP');

/** Ficha ativa que usa o exercício (só a prescrição sabe; RN05 impede excluir nesse caso). */
export interface ActiveExerciseUsage {
  mesocycleId: string;
  mesocycleName: string;
  studentName: string;
}

export interface ExerciseUsage {
  activeUsages(exerciseId: string): Promise<ActiveExerciseUsage[]>;
}

export const EXERCISE_USAGE = Symbol('EXERCISE_USAGE');
