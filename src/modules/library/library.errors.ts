import { DomainError } from '../../shared-kernel/errors/index.js';
import type { ActiveExerciseUsage } from './library.ports.js';

export class ExerciseNameTakenError extends DomainError {
  constructor() {
    super('EXERCISE_NAME_TAKEN', 'Você já tem um exercício com este nome.');
  }
}

export class ExerciseInUseError extends DomainError {
  constructor(usages: ActiveExerciseUsage[]) {
    super(
      'EXERCISE_IN_USE',
      'Exercício em uso por fichas ativas.',
      usages.map((usage) => ({ ...usage })),
    );
  }
}

/** Exercício base é da biblioteca comum: ninguém edita nem exclui. */
export class BaseExerciseReadOnlyError extends DomainError {
  constructor() {
    super('FORBIDDEN', 'Exercícios base são somente leitura.');
  }
}
