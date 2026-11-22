import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiPage,
  ApiZodParam,
  ApiZodQuery,
  ZodValidationPipe,
  type PageEnvelope,
} from '../../../shared-kernel/http/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';
import {
  GetTodayWorkoutQuery,
  type TodayWorkoutView,
} from '../application/get-today-workout.query.js';
import {
  SessionHistoryQuery,
  type SessionDetailView,
  type SessionSummaryView,
} from '../application/session-history.query.js';
import {
  sessionDetailResponse,
  sessionSummaryResponse,
  todayWorkoutResponse,
} from './schemas/responses.schema.js';
import {
  listSessionsQuerySchema,
  sessionIdSchema,
  type ListSessionsQuery,
} from './schemas/student-sessions.schema.js';

@ApiTags('execution')
@Roles('STUDENT')
@Controller('me')
export class StudentSessionsController {
  constructor(
    private readonly today: GetTodayWorkoutQuery,
    private readonly history: SessionHistoryQuery,
  ) {}

  /** GET /v1/me/workouts/today */
  @ApiOperation({ summary: 'Tela inicial: o treino da vez, a semana e a sessão em andamento' })
  @ApiData(200, 'Treino do dia (workout null sem ficha ativa)', todayWorkoutResponse)
  @Get('workouts/today')
  todayWorkout(@CurrentUser() user: AuthenticatedUser): Promise<TodayWorkoutView> {
    return this.today.execute(user.id);
  }

  /** GET /v1/me/sessions?from=&to=&cursor= */
  @ApiOperation({ summary: 'Histórico de sessões finalizadas, mais recentes primeiro' })
  @ApiZodQuery(listSessionsQuerySchema)
  @ApiPage('Página do histórico', sessionSummaryResponse)
  @Get('sessions')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listSessionsQuerySchema)) query: ListSessionsQuery,
  ): Promise<PageEnvelope<SessionSummaryView>> {
    return this.history.list(user.id, {
      ...query,
      from: query.from as LocalDate | undefined,
      to: query.to as LocalDate | undefined,
    });
  }

  /** GET /v1/me/sessions/active */
  @ApiOperation({ summary: 'Sessão em andamento, série a série (null se não há)' })
  @ApiData(200, 'Sessão em andamento ou null', sessionDetailResponse.nullable())
  @Get('sessions/active')
  active(@CurrentUser() user: AuthenticatedUser): Promise<SessionDetailView | null> {
    return this.history.active(user.id);
  }

  /** GET /v1/me/sessions/:sessionId */
  @ApiOperation({ summary: 'Detalhe série a série de uma sessão' })
  @ApiZodParam('sessionId', sessionIdSchema)
  @ApiData(200, 'Sessão com exercícios e séries', sessionDetailResponse)
  @ApiErrors('NOT_FOUND')
  @Get('sessions/:sessionId')
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId', new ZodValidationPipe(sessionIdSchema)) id: string,
  ): Promise<SessionDetailView> {
    return this.history.detail(user.id, id);
  }
}
