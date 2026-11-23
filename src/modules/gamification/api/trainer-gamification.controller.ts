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
  type PortfolioItem,
  type StudentGamificationCard,
  type WeekView,
} from '../application/gamification.queries.js';
import {
  badgesQuerySchema,
  portfolioQuerySchema,
  studentIdSchema,
  weeksQuerySchema,
  type BadgesQuery,
  type PortfolioQuery,
  type WeeksQuery,
} from './schemas/gamification.schema.js';
import {
  badgesResponse,
  portfolioItemResponse,
  studentGamificationResponse,
  weekResponse,
} from './schemas/responses.schema.js';

/** Visão do treinador, só leitura (RN12): nenhuma ação edita pontos, sequência ou badges. */
@ApiTags('gamification')
@Roles('TRAINER')
@Controller()
export class TrainerGamificationController {
  constructor(private readonly gamification: GamificationQueries) {}

  /** GET /v1/students/:studentId/gamification */
  @ApiOperation({ summary: 'Cartão de gamificação de um aluno do treinador' })
  @ApiZodParam('studentId', studentIdSchema)
  @ApiData(200, 'Sequência, semana e badges recentes', studentGamificationResponse)
  @ApiErrors('NOT_FOUND')
  @Get('students/:studentId/gamification')
  student(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', new ZodValidationPipe(studentIdSchema)) studentId: string,
  ): Promise<StudentGamificationCard> {
    return this.gamification.studentCard(user.id, studentId);
  }

  /** GET /v1/students/:studentId/badges */
  @ApiOperation({ summary: 'Badges do aluno (estado e progresso), como o aluno vê' })
  @ApiZodParam('studentId', studentIdSchema)
  @ApiZodQuery(badgesQuerySchema)
  @ApiData(200, 'Badges', badgesResponse)
  @ApiErrors('NOT_FOUND')
  @Get('students/:studentId/badges')
  badges(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', new ZodValidationPipe(studentIdSchema)) studentId: string,
    @Query(new ZodValidationPipe(badgesQuerySchema)) query: BadgesQuery,
  ): Promise<BadgeView[]> {
    return this.gamification.studentBadges(user.id, studentId, query);
  }

  /** GET /v1/students/:studentId/gamification/weeks */
  @ApiOperation({ summary: 'Histórico de semanas do aluno, da mais recente para a mais antiga' })
  @ApiZodParam('studentId', studentIdSchema)
  @ApiZodQuery(weeksQuerySchema)
  @ApiPage('Página de semanas', weekResponse)
  @ApiErrors('NOT_FOUND')
  @Get('students/:studentId/gamification/weeks')
  weeks(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', new ZodValidationPipe(studentIdSchema)) studentId: string,
    @Query(new ZodValidationPipe(weeksQuerySchema)) query: WeeksQuery,
  ): Promise<PageEnvelope<WeekView>> {
    return this.gamification.studentWeeks(user.id, studentId, query);
  }

  /** GET /v1/gamification/portfolio?atRisk=&sort=&cursor= */
  @ApiOperation({ summary: 'Carteira: sequência e último badge de cada aluno (sem ranking)' })
  @ApiZodQuery(portfolioQuerySchema)
  @ApiPage('Página da carteira', portfolioItemResponse)
  @Get('gamification/portfolio')
  portfolio(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(portfolioQuerySchema)) query: PortfolioQuery,
  ): Promise<PageEnvelope<PortfolioItem>> {
    return this.gamification.portfolio(user.id, query);
  }
}
