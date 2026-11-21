/**
 * Portas que a biblioteca usa de módulos acima dela na hierarquia. As implementações são ligadas
 * em app-ports.module.ts, na composição do processo.
 */

/** Treinador com vínculo ativo do aluno (linking), ou `null` para aluno autônomo. */
export interface StudentTrainerLookup {
  activeTrainerOf(studentId: string): Promise<string | null>;
}

export const STUDENT_TRAINER_LOOKUP = Symbol('STUDENT_TRAINER_LOOKUP');
