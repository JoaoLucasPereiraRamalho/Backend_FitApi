import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiPage,
  ApiZodParam,
  ApiZodQuery,
  ZodValidationPipe,
  type PageEnvelope,
} from '../../shared-kernel/http/index.js';
import type { ExerciseDetailResponse, ExerciseResponse } from './exercise.mapper.js';
import { ExercisesService } from './exercises.service.js';
import {
  exerciseIdSchema,
  listExercisesQuerySchema,
  type ListExercisesQuery,
} from './schemas/exercises.schema.js';
import { exerciseDetailResponse, exerciseResponse } from './schemas/responses.schema.js';

@ApiTags('library')
@Controller('exercises')
export class ExercisesController {
  constructor(private readonly exercises: ExercisesService) {}

  /** GET /v1/exercises — base e próprios, por nome, com busca e filtros. */
  @ApiOperation({ summary: 'Exercícios base e do próprio usuário, com busca e filtros' })
  @ApiZodQuery(listExercisesQuerySchema)
  @ApiPage('Página de exercícios, por nome', exerciseResponse)
  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listExercisesQuerySchema)) query: ListExercisesQuery,
  ): Promise<PageEnvelope<ExerciseResponse>> {
    return this.exercises.list(user, query);
  }

  /** GET /v1/exercises/:exerciseId — instruções, mídia e alternativas. */
  @ApiOperation({ summary: 'Detalhe do exercício com instruções, mídia e alternativas' })
  @ApiZodParam('exerciseId', exerciseIdSchema)
  @ApiData(200, 'Exercício visível para quem consulta', exerciseDetailResponse)
  @ApiErrors('NOT_FOUND')
  @Get(':exerciseId')
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('exerciseId', new ZodValidationPipe(exerciseIdSchema)) exerciseId: string,
  ): Promise<ExerciseDetailResponse> {
    return this.exercises.detail(user, exerciseId);
  }
}
