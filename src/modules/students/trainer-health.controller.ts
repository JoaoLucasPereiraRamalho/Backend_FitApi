import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiZodParam,
  ZodValidationPipe,
} from '../../shared-kernel/http/index.js';
import { StudentOwnershipGuard } from '../linking/index.js';
import type { AnamnesisResponse } from './anamnesis.mapper.js';
import { AnamnesisService } from './anamnesis.service.js';
import { anamnesisResponse } from './schemas/responses.schema.js';
import { studentIdSchema } from './schemas/student-id.schema.js';

/** Dados de saúde do aluno lidos pelo treinador vinculado; toda leitura é auditada. */
@ApiTags('students')
@Roles('TRAINER')
@UseGuards(StudentOwnershipGuard)
@Controller('students/:studentId')
export class TrainerHealthController {
  constructor(private readonly anamnesis: AnamnesisService) {}

  /** GET /v1/students/:studentId/anamnesis */
  @ApiOperation({ summary: 'Anamnese atual do aluno (leitura registrada em auditoria)' })
  @ApiZodParam('studentId', studentIdSchema)
  @ApiData(200, 'Versão atual, ou null se o aluno não preencheu', anamnesisResponse.nullable())
  @ApiErrors('NOT_FOUND')
  @Get('anamnesis')
  anamnesisOf(
    @CurrentUser() trainer: AuthenticatedUser,
    @Param('studentId', new ZodValidationPipe(studentIdSchema)) studentId: string,
  ): Promise<AnamnesisResponse | null> {
    return this.anamnesis.readByTrainer(trainer, studentId);
  }
}
