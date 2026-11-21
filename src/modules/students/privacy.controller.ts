import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiPage,
  ApiZodQuery,
  pageQuerySchema,
  ZodValidationPipe,
  type PageEnvelope,
  type PageQuery,
} from '../../shared-kernel/http/index.js';
import { PrivacyService, type AccessLogItem } from './privacy.service.js';
import { accessLogItemResponse } from './schemas/responses.schema.js';

@ApiTags('privacy')
@Roles('STUDENT')
@Controller('me/privacy')
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  /** GET /v1/me/privacy/access-log — quem leu os dados de saúde do aluno, mais recentes antes. */
  @ApiOperation({
    summary: 'Quem leu meus dados de saúde (anamnese, medidas), mais recentes antes',
  })
  @ApiZodQuery(pageQuerySchema)
  @ApiPage('Página do registro de acessos', accessLogItemResponse)
  @Get('access-log')
  accessLog(
    @CurrentUser() student: AuthenticatedUser,
    @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery,
  ): Promise<PageEnvelope<AccessLogItem>> {
    return this.privacy.accessLog(student, query);
  }
}
