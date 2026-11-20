import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { LinkUseRateLimit } from '../../platform/rate-limit/index.js';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { ZodValidationPipe } from '../../shared-kernel/http/index.js';
import { LinksService, type LinkResponse } from './links.service.js';
import { acceptInviteSchema, type AcceptInviteInput } from './schemas/accept-invite.schema.js';

/** Separado do InvitesController, que é só de treinador: aceitar é do aluno. */
@Roles('STUDENT')
@Controller('invites')
export class InviteAcceptanceController {
  constructor(private readonly links: LinksService) {}

  /** POST /v1/invites/accept — 201 com o vínculo; 409 ALREADY_LINKED se já houver treinador. */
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
