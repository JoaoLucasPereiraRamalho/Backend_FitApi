import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiData, ApiErrors, ApiZodBody } from '../../shared-kernel/http/index.js';
import { linkResponse } from './schemas/responses.schema.js';
import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { LinkUseRateLimit } from '../../platform/rate-limit/index.js';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { ZodValidationPipe } from '../../shared-kernel/http/index.js';
import { LinksService, type LinkResponse } from './links.service.js';
import { acceptInviteSchema, type AcceptInviteInput } from './schemas/accept-invite.schema.js';

/** Separado do InvitesController, que é só de treinador: aceitar é do aluno. */
@ApiTags('invites')
@Roles('STUDENT')
@Controller('invites')
export class InviteAcceptanceController {
  constructor(private readonly links: LinksService) {}

  /** POST /v1/invites/accept — 201 com o vínculo; 409 ALREADY_LINKED se já houver treinador. */
  @ApiOperation({ summary: 'Aluno aceita o convite e o vínculo é criado' })
  @ApiZodBody(acceptInviteSchema)
  @ApiData(201, 'Vínculo ativo', linkResponse)
  @ApiErrors('NOT_FOUND', 'INVITE_EXPIRED', 'INVITE_REVOKED', 'INVITE_USED', 'ALREADY_LINKED')
  @LinkUseRateLimit()
  @Post('accept')
  @HttpCode(HttpStatus.CREATED)
  accept(
    @CurrentUser() student: AuthenticatedUser,
    @Body(new ZodValidationPipe(acceptInviteSchema)) body: AcceptInviteInput,
  ): Promise<LinkResponse> {
    return this.links.acceptInvite(student, body.inviteId);
  }
}
