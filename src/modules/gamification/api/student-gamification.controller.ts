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
import {
  GamificationQueries,
  type BadgeView,
  type GamificationOverview,
  type WeekDetailView,
  type WeekView,
} from '../application/gamification.queries.js';
import {
  badgeKeySchema,
  badgesQuerySchema,
  weeksQuerySchema,
  weekStartSchema,
  type BadgesQuery,
  type WeeksQuery,
} from './schemas/gamification.schema.js';
import {
  badgeResponse,
  badgesResponse,
  gamificationResponse,
  weekDetailResponse,
  weekResponse,
} from './schemas/responses.schema.js';

/** Gamificação do aluno: só leitura (RN12). Não existe rota que conceda ou edite nada. */
@ApiTags('gamification')
@Roles('STUDENT')
@Controller('me')
export class StudentGamificationController {
  constructor(private readonly gamification: GamificationQueries) {}

  /** GET /v1/me/gamification */
  @ApiOperation({ summary: 'Semana atual, meta, sequência, trilha e badges recentes' })
  @ApiData(200, 'Estado da gamificação', gamificationResponse)
  @Get('gamification')
  overview(@CurrentUser() user: AuthenticatedUser): Promise<GamificationOverview> {
    return this.gamification.overview(user.id);
  }

  /** GET /v1/me/gamification/weeks?cursor= */
  @ApiOperation({ summary: 'Histórico de semanas, da mais recente para a mais antiga' })
  @ApiZodQuery(weeksQuerySchema)
  @ApiPage('Página de semanas', weekResponse)
  @Get('gamification/weeks')
  weeks(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(weeksQuerySchema)) query: WeeksQuery,
  ): Promise<PageEnvelope<WeekView>> {
    return this.gamification.weeks(user.id, query);
  }

  /** GET /v1/me/gamification/weeks/:weekStart */
  @ApiOperation({ summary: 'Dias treinados de uma semana (weekStart é a segunda-feira)' })
  @ApiZodParam('weekStart', weekStartSchema)
  @ApiData(200, 'Semana com os dias', weekDetailResponse)
  @Get('gamification/weeks/:weekStart')
  week(
    @CurrentUser() user: AuthenticatedUser,
    @Param('weekStart', new ZodValidationPipe(weekStartSchema)) weekStart: string,
  ): Promise<WeekDetailView> {
    return this.gamification.week(user.id, weekStart);
  }

  /** GET /v1/me/badges?category=&state= */
  @ApiOperation({ summary: 'Catálogo de badges com o estado e o progresso do aluno' })
  @ApiZodQuery(badgesQuerySchema)
  @ApiData(200, 'Badges', badgesResponse)
  @Get('badges')
  badges(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(badgesQuerySchema)) query: BadgesQuery,
  ): Promise<BadgeView[]> {
    return this.gamification.badges(user.id, query);
  }

  /** GET /v1/me/badges/:badgeKey */
  @ApiOperation({ summary: 'Detalhe de um badge' })
  @ApiZodParam('badgeKey', badgeKeySchema)
  @ApiData(200, 'Badge', badgeResponse)
  @ApiErrors('NOT_FOUND')
  @Get('badges/:badgeKey')
  badge(
    @CurrentUser() user: AuthenticatedUser,
    @Param('badgeKey', new ZodValidationPipe(badgeKeySchema)) badgeKey: string,
  ): Promise<BadgeView> {
    return this.gamification.badge(user.id, badgeKey);
  }
}
