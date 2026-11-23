/**
 * Alunos do treinador, lidos de linking e identity sem a gamificação importar esses módulos: a
 * composição em app-ports.module.ts liga as consultas públicas deles.
 */
export interface TrainerRoster {
  /** Aluno sem vínculo ativo com o treinador vira 404 (NOT_FOUND), nunca 403. */
  assertTrainerOwnsStudent(trainerId: string, studentId: string): Promise<void>;
  activeStudentsOf(trainerId: string): Promise<{ id: string; name: string }[]>;
}

export const TRAINER_ROSTER = Symbol('TRAINER_ROSTER');
