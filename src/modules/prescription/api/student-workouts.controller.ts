import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiZodParam,
  ApiZodQuery,
  ZodValidationPipe,
} from '../../../shared-kernel/http/index.js';
import type { MesocycleView } from '../application/mesocycle-view.js';
import {
  StudentWorkoutsQuery,
  type WorkoutSummaryView,
  type WorkoutView,
} from '../application/student-workouts.query.js';
import {
  mesocycleResponse,
  workoutResponse,
  workoutSummaryResponse,
} from './schemas/responses.schema.js';
import {
  listWorkoutsQuerySchema,
  prescribedSessionIdSchema,
  type ListWorkoutsQuery,
} from './schemas/student-workouts.schema.js';

@ApiTags('prescription')
@Roles('STUDENT')
@Controller('me')
export class StudentWorkoutsController {
  constructor(private readonly workouts: StudentWorkoutsQuery) {}

  /** GET /v1/me/mesocycle/active */
  @ApiOperation({ summary: 'Ficha ativa do aluno, completa (null sem ficha ativa)' })
  @ApiData(200, 'Ficha ativa ou null', mesocycleResponse.nullable())
  @Get('mesocycle/active')
  active(@CurrentUser() user: AuthenticatedUser): Promise<MesocycleView | null> {
    return this.workouts.active(user);
  }

  /** GET /v1/me/workouts?search= */
  @ApiOperation({ summary: 'Meus treinos: as sessões da ficha ativa (vazio sem ficha ativa)' })
  @ApiZodQuery(listWorkoutsQuerySchema)
  @ApiData(200, 'Sessões na ordem da rotação', z.array(workoutSummaryResponse))
  @Get('workouts')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listWorkoutsQuerySchema)) query: ListWorkoutsQuery,
  ): Promise<WorkoutSummaryView[]> {
    return this.workouts.list(user, query.search);
  }

  /** GET /v1/me/workouts/:prescribedSessionId */
  @ApiOperation({ summary: 'Prévia da sessão prescrita (sem iniciar o treino)' })
  @ApiZodParam('prescribedSessionId', prescribedSessionIdSchema)
  @ApiData(200, 'Sessão com os exercícios e parâmetros', workoutResponse)
  @ApiErrors('NOT_FOUND')
  @Get('workouts/:prescribedSessionId')
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('prescribedSessionId', new ZodValidationPipe(prescribedSessionIdSchema)) id: string,
  ): Promise<WorkoutView> {
    return this.workouts.detail(user, id);
  }
}
