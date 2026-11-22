import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiZodParam,
  ApiZodQuery,
  ZodValidationPipe,
} from '../../../shared-kernel/http/index.js';
import { GetProgressQuery, type ProgressView } from '../application/get-progress.query.js';
import {
  progressQuerySchema,
  studentIdSchema,
  type ProgressQuery,
} from './schemas/progress.schema.js';
import { progressResponse } from './schemas/responses.schema.js';

@ApiTags('progress')
@Controller()
export class ProgressController {
  constructor(private readonly progress: GetProgressQuery) {}

  /** GET /v1/me/progress */
  @ApiOperation({ summary: 'Evolução do aluno: pontos semanais de volume ou carga e cartões' })
  @ApiZodQuery(progressQuerySchema)
  @ApiData(200, 'Série semanal e cartões', progressResponse)
  @Roles('STUDENT')
  @Get('me/progress')
  mine(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(progressQuerySchema)) query: ProgressQuery,
  ): Promise<ProgressView> {
    return this.progress.forStudent(user.id, query);
  }

  /** GET /v1/students/:studentId/progress */
  @ApiOperation({ summary: 'Evolução de um aluno do treinador (mesmo contrato do aluno)' })
  @ApiZodParam('studentId', studentIdSchema)
  @ApiZodQuery(progressQuerySchema)
  @ApiData(200, 'Série semanal e cartões', progressResponse)
  @ApiErrors('NOT_FOUND')
  @Roles('TRAINER')
  @Get('students/:studentId/progress')
  ofStudent(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', new ZodValidationPipe(studentIdSchema)) studentId: string,
    @Query(new ZodValidationPipe(progressQuerySchema)) query: ProgressQuery,
  ): Promise<ProgressView> {
    return this.progress.forTrainer(user.id, studentId, query);
  }
}
