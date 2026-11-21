import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { ApiData, ApiZodBody, ZodValidationPipe } from '../../shared-kernel/http/index.js';
import type { AnamnesisResponse } from './anamnesis.mapper.js';
import { AnamnesisService } from './anamnesis.service.js';
import { saveAnamnesisSchema, type SaveAnamnesisInput } from './schemas/anamnesis.schema.js';
import { anamnesisResponse } from './schemas/responses.schema.js';

@ApiTags('students')
@Roles('STUDENT')
@Controller('me/anamnesis')
export class AnamnesisController {
  constructor(private readonly anamnesis: AnamnesisService) {}

  /** GET /v1/me/anamnesis — versão atual, ou `null` se ainda não foi preenchida. */
  @ApiOperation({ summary: 'Anamnese atual do aluno (null se ainda não preencheu)' })
  @ApiData(200, 'Versão atual da anamnese', anamnesisResponse.nullable())
  @Get()
  current(@CurrentUser() student: AuthenticatedUser): Promise<AnamnesisResponse | null> {
    return this.anamnesis.current(student.id);
  }

  /** PUT /v1/me/anamnesis — grava uma versão nova; a anterior fica no histórico. */
  @ApiOperation({ summary: 'Preenche ou atualiza a anamnese (gera nova versão)' })
  @ApiZodBody(saveAnamnesisSchema)
  @ApiData(200, 'Versão gravada', anamnesisResponse)
  @Put()
  save(
    @CurrentUser() student: AuthenticatedUser,
    @Body(new ZodValidationPipe(saveAnamnesisSchema)) body: SaveAnamnesisInput,
  ): Promise<AnamnesisResponse> {
    return this.anamnesis.save(student, body);
  }
}
