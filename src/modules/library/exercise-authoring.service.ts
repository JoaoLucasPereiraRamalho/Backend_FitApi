import { Inject, Injectable } from '@nestjs/common';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork, type TransactionContext } from '../../platform/database/index.js';
import { ForbiddenRoleError, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError, ValidationError } from '../../shared-kernel/errors/index.js';
import { FileQueries } from '../files/index.js';
import { CatalogRepository } from './catalog.repository.js';
import { toExerciseResponse, type ExerciseResponse } from './exercise.mapper.js';
import { ExercisesRepository, type ExerciseRow } from './exercises.repository.js';
import { BaseExerciseReadOnlyError, ExerciseInUseError } from './library.errors.js';
import {
  EXERCISE_USAGE,
  STUDENT_TRAINER_LOOKUP,
  type ExerciseUsage,
  type StudentTrainerLookup,
} from './library.ports.js';
import type { CreateExerciseInput, UpdateExerciseInput } from './schemas/exercises.schema.js';

type FieldError = { field: string; rule: string; message: string };

/**
 * Exercícios personalizados: o treinador e o aluno autônomo criam os seus; só o dono edita ou
 * arquiva. Nunca há `badgeKey` aqui (RN10): o schema recusa o campo e o banco tem CHECK.
 */
@Injectable()
export class ExerciseAuthoringService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly exercises: ExercisesRepository,
    private readonly catalogs: CatalogRepository,
    private readonly files: FileQueries,
    @Inject(STUDENT_TRAINER_LOOKUP) private readonly trainers: StudentTrainerLookup,
    @Inject(EXERCISE_USAGE) private readonly usage: ExerciseUsage,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async create(user: AuthenticatedUser, input: CreateExerciseInput): Promise<ExerciseResponse> {
    // Aluno com treinador usa os exercícios que o treinador prescreve.
    if (user.role === 'STUDENT' && (await this.trainers.activeTrainerOf(user.id)) !== null) {
      throw new ForbiddenRoleError();
    }
    await this.assertMedia(user, input.mediaFileId);
    const row = await this.uow.run(async (tx) => {
      await this.assertCatalogs(tx, input);
      return this.exercises.create(tx, {
        id: this.ids.next(),
        ownerId: user.id,
        name: input.name,
        muscleGroupKey: input.muscleGroupKey,
        equipmentKey: input.equipmentKey,
        instructions: input.instructions,
        videoUrl: input.videoUrl ?? null,
        mediaFileId: input.mediaFileId ?? null,
        createdAt: this.clock.now(),
      });
    });
    return this.respond(row);
  }

  async update(
    user: AuthenticatedUser,
    exerciseId: string,
    input: UpdateExerciseInput,
  ): Promise<ExerciseResponse> {
    await this.assertMedia(user, input.mediaFileId);
    const row = await this.uow.run(async (tx) => {
      await this.findOwned(tx, user, exerciseId);
      await this.assertCatalogs(tx, input);
      return this.exercises.update(tx, exerciseId, input, this.clock.now());
    });
    return this.respond(row);
  }

  /** Arquiva (exclusão lógica). Em ficha ativa não pode: 409 com as fichas que o usam. */
  async archive(user: AuthenticatedUser, exerciseId: string): Promise<void> {
    await this.uow.run((tx) => this.findOwned(tx, user, exerciseId));
    const usages = await this.usage.activeUsages(exerciseId);
    if (usages.length > 0) throw new ExerciseInUseError(usages);
    await this.uow.run((tx) => this.exercises.archive(tx, exerciseId, this.clock.now()));
  }

  /** Base é somente leitura (403); personalizado de outro dono não existe para quem pede (404). */
  private async findOwned(
    tx: TransactionContext,
    user: AuthenticatedUser,
    exerciseId: string,
  ): Promise<ExerciseRow> {
    const row = await this.exercises.findById(tx, exerciseId);
    if (!row) throw new NotFoundError();
    if (row.ownerId === null) throw new BaseExerciseReadOnlyError();
    if (row.ownerId !== user.id) throw new NotFoundError();
    return row;
  }

  private async assertCatalogs(
    tx: TransactionContext,
    input: { muscleGroupKey?: string; equipmentKey?: string },
  ): Promise<void> {
    const errors: FieldError[] = [];
    if (
      input.muscleGroupKey &&
      !(await this.catalogs.muscleGroupExists(tx, input.muscleGroupKey))
    ) {
      errors.push({ field: 'muscleGroupKey', rule: 'catalog', message: 'Grupamento inexistente.' });
    }
    if (input.equipmentKey && !(await this.catalogs.equipmentExists(tx, input.equipmentKey))) {
      errors.push({ field: 'equipmentKey', rule: 'catalog', message: 'Equipamento inexistente.' });
    }
    if (errors.length > 0) throw new ValidationError(errors);
  }

  /** Mídia anexada precisa ter sido enviada e confirmada pelo próprio usuário. */
  private async assertMedia(user: AuthenticatedUser, fileId: string | null | undefined) {
    if (!fileId) return;
    if (!(await this.files.isUsableExerciseMedia(fileId, user.id))) {
      throw new ValidationError([
        {
          field: 'mediaFileId',
          rule: 'file',
          message: 'Envie e confirme a mídia antes de anexá-la.',
        },
      ]);
    }
  }

  private async respond(row: ExerciseRow): Promise<ExerciseResponse> {
    if (!row.mediaFileId) return toExerciseResponse(row, undefined);
    const media = await this.files.signedMedia([row.mediaFileId]);
    return toExerciseResponse(row, media.get(row.mediaFileId));
  }
}
