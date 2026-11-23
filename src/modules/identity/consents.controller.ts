import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiZodBody,
  ApiZodParam,
  ZodValidationPipe,
} from '../../shared-kernel/http/index.js';
import { ConsentsService, type ConsentsView } from './consents.service.js';
import {
  consentsResponse,
  consentTypeSchema,
  grantConsentSchema,
  type ConsentTypeInput,
  type GrantConsentInput,
} from './schemas/consents.schema.js';

@ApiTags('privacy')
@Controller('me/consents')
export class ConsentsController {
  constructor(private readonly consents: ConsentsService) {}

  /** GET /v1/me/consents */
  @ApiOperation({
    summary: 'Consentimentos, versões vigentes e o que falta aceitar de novo',
  })
  @ApiData(200, 'Consentimentos', consentsResponse)
  @Get()
  status(@CurrentUser() user: AuthenticatedUser): Promise<ConsentsView> {
    return this.consents.status(user);
  }

  /** POST /v1/me/consents */
  @ApiOperation({ summary: 'Registra o aceite da versão vigente de um documento' })
  @ApiZodBody(grantConsentSchema)
  @ApiData(200, 'Consentimentos', consentsResponse)
  @ApiErrors('CONSENT_VERSION_OUTDATED')
  @HttpCode(HttpStatus.OK)
  @Post()
  grant(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(grantConsentSchema)) body: GrantConsentInput,
  ): Promise<ConsentsView> {
    return this.consents.grant(user, body);
  }

  /** DELETE /v1/me/consents/:type */
  @ApiOperation({ summary: 'Retira o consentimento de dados de saúde ou de comunicação' })
  @ApiZodParam('type', consentTypeSchema)
  @ApiData(200, 'Consentimentos', consentsResponse)
  @ApiErrors('CONSENT_NOT_REVOCABLE')
  @Delete(':type')
  revoke(
    @CurrentUser() user: AuthenticatedUser,
    @Param('type', new ZodValidationPipe(consentTypeSchema)) type: ConsentTypeInput,
  ): Promise<ConsentsView> {
    return this.consents.revoke(user, type);
  }
}
