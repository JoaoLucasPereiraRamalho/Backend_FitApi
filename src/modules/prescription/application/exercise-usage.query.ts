import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../../platform/database/index.js';
import { MESOCYCLE_REPOSITORY, type MesocycleRepository } from './ports/mesocycle.repository.js';

/** Fichas ativas que usam o exercício; a composição completa com o nome do aluno (app-ports). */
@Injectable()
export class ExerciseUsageQuery {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(MESOCYCLE_REPOSITORY) private readonly mesocycles: MesocycleRepository,
  ) {}

  execute(exerciseId: string) {
    return this.uow.run((tx) => this.mesocycles.activeUsingExercise(tx, exerciseId));
  }
}
