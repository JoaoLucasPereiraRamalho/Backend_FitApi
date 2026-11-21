import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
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
import { StudentOwnershipGuard } from '../linking/index.js';
import type { BodyMeasurementResponse } from './body-measurement.mapper.js';
import { BodyMeasurementsService } from './body-measurements.service.js';
import {
  createBodyMeasurementSchema,
  listBodyMeasurementsQuerySchema,
  measurementIdSchema,
  type CreateBodyMeasurementInput,
  type ListBodyMeasurementsQuery,
} from './schemas/body-measurements.schema.js';
import { bodyMeasurementResponse } from './schemas/responses.schema.js';
import { studentIdSchema } from './schemas/student-id.schema.js';

@ApiTags('students')
@Controller()
export class BodyMeasurementsController {
  constructor(private readonly measurements: BodyMeasurementsService) {}

  /** POST /v1/me/body-measurements */
  @ApiOperation({ summary: 'Registra peso e medidas do aluno' })
  @ApiZodBody(createBodyMeasurementSchema)
  @ApiData(201, 'Medida registrada', bodyMeasurementResponse)
  @Roles('STUDENT')
  @Post('me/body-measurements')
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() student: AuthenticatedUser,
    @Body(new ZodValidationPipe(createBodyMeasurementSchema)) body: CreateBodyMeasurementInput,
  ): Promise<BodyMeasurementResponse> {
    return this.measurements.create(student, body);
  }

  /** GET /v1/me/body-measurements?from=&to= */
  @ApiOperation({ summary: 'Histórico de medidas do aluno, mais recentes primeiro' })
  @ApiZodQuery(listBodyMeasurementsQuerySchema)
  @ApiPage('Página de medidas', bodyMeasurementResponse)
  @Roles('STUDENT')
  @Get('me/body-measurements')
  listMine(
    @CurrentUser() student: AuthenticatedUser,
    @Query(new ZodValidationPipe(listBodyMeasurementsQuerySchema)) query: ListBodyMeasurementsQuery,
  ): Promise<PageEnvelope<BodyMeasurementResponse>> {
    return this.measurements.listMine(student, query);
  }

  /** DELETE /v1/me/body-measurements/:measurementId */
  @ApiOperation({ summary: 'Apaga uma medida do próprio aluno' })
  @ApiZodParam('measurementId', measurementIdSchema)
  @ApiNoContent('Medida apagada')
  @ApiErrors('NOT_FOUND')
  @Roles('STUDENT')
  @Delete('me/body-measurements/:measurementId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() student: AuthenticatedUser,
    @Param('measurementId', new ZodValidationPipe(measurementIdSchema)) measurementId: string,
  ): Promise<void> {
    await this.measurements.remove(student, measurementId);
  }

  /** GET /v1/students/:studentId/body-measurements — leitura auditada. */
  @ApiOperation({ summary: 'Medidas do aluno para o treinador (leitura registrada em auditoria)' })
  @ApiZodParam('studentId', studentIdSchema)
  @ApiZodQuery(listBodyMeasurementsQuerySchema)
  @ApiPage('Página de medidas', bodyMeasurementResponse)
  @ApiErrors('NOT_FOUND')
  @Roles('TRAINER')
  @UseGuards(StudentOwnershipGuard)
  @Get('students/:studentId/body-measurements')
  listForTrainer(
    @CurrentUser() trainer: AuthenticatedUser,
    @Param('studentId', new ZodValidationPipe(studentIdSchema)) studentId: string,
    @Query(new ZodValidationPipe(listBodyMeasurementsQuerySchema)) query: ListBodyMeasurementsQuery,
  ): Promise<PageEnvelope<BodyMeasurementResponse>> {
    return this.measurements.listForTrainer(trainer, studentId, query);
  }
}
