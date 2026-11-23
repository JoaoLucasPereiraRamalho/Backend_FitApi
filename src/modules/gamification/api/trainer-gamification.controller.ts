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
  type PortfolioItem,
  type StudentGamificationCard,
} from '../application/gamification.queries.js';
import {
  portfolioQuerySchema,
  studentIdSchema,
  type PortfolioQuery,
} from './schemas/gamification.schema.js';
import { portfolioItemResponse, studentGamificationResponse } from './schemas/responses.schema.js';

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
