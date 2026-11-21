import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import { buildPage, decodeCursor, type PageEnvelope } from '../../shared-kernel/http/index.js';
import { FileQueries } from '../files/index.js';
import {
  toExerciseResponse,
  toExerciseSummary,
  type ExerciseDetailResponse,
  type ExerciseResponse,
} from './exercise.mapper.js';
import { ExercisesRepository, type ExerciseRow } from './exercises.repository.js';
import { STUDENT_TRAINER_LOOKUP, type StudentTrainerLookup } from './library.ports.js';
import type { ListExercisesQuery } from './schemas/exercises.schema.js';

const cursorSchema = z.object({ name: z.string(), id: z.uuid() });

@Injectable()
export class ExercisesService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly exercises: ExercisesRepository,
    private readonly files: FileQueries,
    @Inject(STUDENT_TRAINER_LOOKUP) private readonly trainers: StudentTrainerLookup,
  ) {}

  /** Base (todos veem) e personalizados do próprio usuário, por nome, com busca e filtros. */
  async list(
    user: AuthenticatedUser,
    query: ListExercisesQuery,
  ): Promise<PageEnvelope<ExerciseResponse>> {
    const after = query.cursor ? decodeCursor(query.cursor, cursorSchema) : undefined;
    const rows = await this.uow.run((tx) =>
      this.exercises.list(tx, {
        viewerId: user.id,
        scope: query.scope,
        search: query.search || undefined,
        muscleGroup: query.muscleGroup,
        equipment: query.equipment,
        after,
        limit: query.limit,
      }),
    );
    const media = await this.files.signedMedia(mediaIds(rows.slice(0, query.limit)));
    return buildPage(
      rows,
      query.limit,
      (row) => toExerciseResponse(row, row.mediaFileId ? media.get(row.mediaFileId) : undefined),
      (row) => ({ name: row.name, id: row.id }),
    );
  }

  /**
   * Detalhe com mídia e alternativas. Personalizado é visível ao dono e, só aqui, aos alunos
   * dele (vão ver o exercício na ficha). Alternativas: as da base e as aprovadas pelo dono da
   * ficha (o próprio treinador, ou o treinador do aluno). Invisível é 404.
   */
  async detail(user: AuthenticatedUser, exerciseId: string): Promise<ExerciseDetailResponse> {
    const trainerId =
      user.role === 'STUDENT' ? await this.trainers.activeTrainerOf(user.id) : user.id;
    const { exercise, alternatives } = await this.uow.run(async (tx) => {
      const found = await this.exercises.findById(tx, exerciseId);
      if (!found || !isVisible(found, user.id, trainerId))
        return { exercise: null, alternatives: [] };
      const approvers = trainerId ? [null, trainerId] : [null];
      const options = await this.exercises.findAlternatives(tx, found.id, approvers);
      return {
        exercise: found,
        alternatives: options.filter((option) => isVisible(option, user.id, trainerId)),
      };
    });
    if (!exercise) throw new NotFoundError();
    const media = await this.files.signedMedia(mediaIds([exercise]));
    return {
      ...toExerciseResponse(
        exercise,
        exercise.mediaFileId ? media.get(exercise.mediaFileId) : undefined,
      ),
      alternatives: alternatives.map(toExerciseSummary),
    };
  }
}

function isVisible(row: ExerciseRow, viewerId: string, trainerId: string | null): boolean {
  return row.ownerId === null || row.ownerId === viewerId || row.ownerId === trainerId;
}

function mediaIds(rows: ExerciseRow[]): string[] {
  return rows.flatMap((row) => (row.mediaFileId ? [row.mediaFileId] : []));
}
