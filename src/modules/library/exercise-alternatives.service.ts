import { Inject, Injectable } from '@nestjs/common';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError, ValidationError } from '../../shared-kernel/errors/index.js';
import { toExerciseSummary, type ExerciseSummary } from './exercise.mapper.js';
import { ExercisesRepository } from './exercises.repository.js';
import { ExercisesService } from './exercises.service.js';

/**
 * Alternativas pré-aprovadas, usadas depois na troca de exercício durante o treino. Cada treinador
 * define as suas para um exercício que ele enxerga (base ou próprio); as da base continuam valendo.
 */
@Injectable()
export class ExerciseAlternativesService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly exercises: ExercisesRepository,
    private readonly reads: ExercisesService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  /** As mesmas alternativas do detalhe, para quem consulta. */
  async list(user: AuthenticatedUser, exerciseId: string): Promise<ExerciseSummary[]> {
    return (await this.reads.detail(user, exerciseId)).alternatives;
  }

  async replace(
    trainer: AuthenticatedUser,
    exerciseId: string,
    alternativeIds: string[],
  ): Promise<ExerciseSummary[]> {
    if (alternativeIds.includes(exerciseId)) {
      throw new ValidationError([
        {
          field: 'exerciseIds',
          rule: 'self',
          message: 'O exercício não pode ser alternativa de si mesmo.',
        },
      ]);
    }
    await this.uow.run(async (tx) => {
      const [exercise] = await this.exercises.findVisibleByIds(tx, [exerciseId], trainer.id);
      if (!exercise) throw new NotFoundError();
      const visible = await this.exercises.findVisibleByIds(tx, alternativeIds, trainer.id);
      const missing = alternativeIds.findIndex((id) => !visible.some((row) => row.id === id));
      if (missing >= 0) {
        // Exercício de outro treinador conta como inexistente (posse sem revelar existência).
        throw new ValidationError([
          {
            field: `exerciseIds[${missing}]`,
            rule: 'visible',
            message: 'Exercício não encontrado na sua biblioteca.',
          },
        ]);
      }
      const now = this.clock.now();
      await this.exercises.replaceAlternatives(tx, {
        exerciseId,
        approvedById: trainer.id,
        alternatives: alternativeIds.map((alternativeId) => ({
          id: this.ids.next(),
          alternativeId,
        })),
        now,
      });
    });
    const rows = await this.uow.run((tx) =>
      this.exercises.findAlternatives(tx, exerciseId, [trainer.id]),
    );
    return rows.map(toExerciseSummary);
  }
}
