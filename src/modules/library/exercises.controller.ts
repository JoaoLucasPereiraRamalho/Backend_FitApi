import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiNoContent,
  ApiPage,
  ApiZodBody,
  ApiZodParam,
  ApiZodQuery,
  ZodValidationPipe,
  type PageEnvelope,
} from '../../shared-kernel/http/index.js';
import type {
  ExerciseDetailResponse,
  ExerciseResponse,
  ExerciseSummary,
} from './exercise.mapper.js';
import { ExerciseAlternativesService } from './exercise-alternatives.service.js';
import { ExerciseAuthoringService } from './exercise-authoring.service.js';
import { ExercisesService } from './exercises.service.js';
import {
  createExerciseSchema,
  exerciseIdSchema,
  listExercisesQuerySchema,
  setAlternativesSchema,
  updateExerciseSchema,
  type CreateExerciseInput,
  type ListExercisesQuery,
  type SetAlternativesInput,
  type UpdateExerciseInput,
} from './schemas/exercises.schema.js';
import {
  alternativesResponse,
  exerciseDetailResponse,
  exerciseResponse,
} from './schemas/responses.schema.js';

@ApiTags('library')
@Controller('exercises')
export class ExercisesController {
  constructor(
    private readonly exercises: ExercisesService,
    private readonly authoring: ExerciseAuthoringService,
    private readonly alternatives: ExerciseAlternativesService,
  ) {}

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

  /** POST /v1/exercises — exercício personalizado do treinador ou do aluno autônomo. */
  @ApiOperation({ summary: 'Cria exercício personalizado (nunca com badgeKey)' })
  @ApiZodBody(createExerciseSchema)
  @ApiData(201, 'Exercício criado', exerciseResponse)
  @ApiErrors('EXERCISE_NAME_TAKEN')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createExerciseSchema)) body: CreateExerciseInput,
  ): Promise<ExerciseResponse> {
    return this.authoring.create(user, body);
  }

  /** PATCH /v1/exercises/:exerciseId — só o dono; base é somente leitura. */
  @ApiOperation({ summary: 'Edita exercício personalizado (base é somente leitura)' })
  @ApiZodParam('exerciseId', exerciseIdSchema)
  @ApiZodBody(updateExerciseSchema)
  @ApiData(200, 'Exercício atualizado', exerciseResponse)
  @ApiErrors('NOT_FOUND', 'EXERCISE_NAME_TAKEN')
  @Patch(':exerciseId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('exerciseId', new ZodValidationPipe(exerciseIdSchema)) exerciseId: string,
    @Body(new ZodValidationPipe(updateExerciseSchema)) body: UpdateExerciseInput,
  ): Promise<ExerciseResponse> {
    return this.authoring.update(user, exerciseId, body);
  }

  /** DELETE /v1/exercises/:exerciseId — arquiva; em ficha ativa responde 409. */
  @ApiOperation({ summary: 'Arquiva exercício personalizado (exclusão lógica)' })
  @ApiZodParam('exerciseId', exerciseIdSchema)
  @ApiNoContent('Exercício arquivado')
  @ApiErrors('NOT_FOUND', 'EXERCISE_IN_USE')
  @Delete(':exerciseId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async archive(
    @CurrentUser() user: AuthenticatedUser,
    @Param('exerciseId', new ZodValidationPipe(exerciseIdSchema)) exerciseId: string,
  ): Promise<void> {
    await this.authoring.archive(user, exerciseId);
  }

  /** GET /v1/exercises/:exerciseId/alternatives — da base e as aprovadas pelo treinador. */
  @ApiOperation({ summary: 'Alternativas pré-aprovadas do exercício' })
  @ApiZodParam('exerciseId', exerciseIdSchema)
  @ApiData(200, 'Alternativas, na ordem definida', alternativesResponse)
  @ApiErrors('NOT_FOUND')
  @Get(':exerciseId/alternatives')
  listAlternatives(
    @CurrentUser() user: AuthenticatedUser,
    @Param('exerciseId', new ZodValidationPipe(exerciseIdSchema)) exerciseId: string,
  ): Promise<ExerciseSummary[]> {
    return this.alternatives.list(user, exerciseId);
  }

  /** PUT /v1/exercises/:exerciseId/alternatives — troca as alternativas aprovadas pelo treinador. */
  @ApiOperation({ summary: 'Define as alternativas aprovadas pelo treinador (lista ordenada)' })
  @ApiZodParam('exerciseId', exerciseIdSchema)
  @ApiZodBody(setAlternativesSchema)
  @ApiData(200, 'Alternativas do treinador, na ordem enviada', alternativesResponse)
  @ApiErrors('NOT_FOUND')
  @Roles('TRAINER')
  @Put(':exerciseId/alternatives')
  replaceAlternatives(
    @CurrentUser() trainer: AuthenticatedUser,
    @Param('exerciseId', new ZodValidationPipe(exerciseIdSchema)) exerciseId: string,
    @Body(new ZodValidationPipe(setAlternativesSchema)) body: SetAlternativesInput,
  ): Promise<ExerciseSummary[]> {
    return this.alternatives.replace(trainer, exerciseId, body.exerciseIds);
  }
}
