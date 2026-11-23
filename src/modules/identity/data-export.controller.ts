import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { LoginRateLimit } from '../../platform/rate-limit/index.js';
import { CurrentUser, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiZodBody,
  ZodValidationPipe,
} from '../../shared-kernel/http/index.js';
import { DataExportService, type DataExportView } from './data-export.service.js';
import {
  dataExportResponse,
  requestDataExportSchema,
  type RequestDataExportInput,
} from './schemas/data-export.schema.js';

@ApiTags('privacy')
@Controller('me/data-export')
export class DataExportController {
  constructor(private readonly exports: DataExportService) {}

  /** POST /v1/me/data-export */
  @ApiOperation({
    summary: 'Pede a exportação dos próprios dados (LGPD); o arquivo é montado em segundo plano',
  })
  @ApiZodBody(requestDataExportSchema)
  @ApiData(202, 'Pedido registrado', dataExportResponse)
  @ApiErrors('DATA_EXPORT_TOO_SOON')
  // Confere a senha: o mesmo limite por IP do login.
  @LoginRateLimit()
  @HttpCode(HttpStatus.ACCEPTED)
  @Post()
  request(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(requestDataExportSchema)) body: RequestDataExportInput,
  ): Promise<DataExportView> {
    return this.exports.request(user, body);
  }

  /** GET /v1/me/data-export */
  @ApiOperation({ summary: 'Última exportação pedida, com o link de download quando pronta' })
  @ApiData(200, 'Última exportação (null se nunca pediu)', dataExportResponse)
  @Get()
  latest(@CurrentUser() user: AuthenticatedUser): Promise<DataExportView | null> {
    return this.exports.latest(user);
  }
}
