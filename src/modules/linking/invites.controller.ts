import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ApiData,
  ApiErrors,
  ApiNoContent,
  ApiPage,
  ApiZodBody,
  ApiZodParam,
  ApiZodQuery,
} from '../../shared-kernel/http/index.js';
import { createdInviteResponse, inviteResponse } from './schemas/responses.schema.js';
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
} from '@nestjs/common';
import { InviteCreationRateLimit } from '../../platform/rate-limit/index.js';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { ZodValidationPipe, type PageEnvelope } from '../../shared-kernel/http/index.js';
import type { CreatedInviteResponse, InviteResponse } from './invite.mapper.js';
import { InvitesService } from './invites.service.js';
import {
  createInviteSchema,
  inviteIdSchema,
  listInvitesQuerySchema,
  type CreateInviteInput,
  type ListInvitesQuery,
} from './schemas/invites.schema.js';

@ApiTags('invites')
@Roles('TRAINER')
@Controller('invites')
export class InvitesController {
  constructor(private readonly invites: InvitesService) {}

  /** POST /v1/invites — link, código e QR; com `email`, o convite também vai por e-mail. */
  @ApiOperation({ summary: 'Cria convite (link, código e QR); com email, envia por e-mail' })
  @ApiZodBody(createInviteSchema)
  @ApiData(201, 'Convite pendente, válido por inviteExpiresInDays', createdInviteResponse)
  @InviteCreationRateLimit()
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() trainer: AuthenticatedUser,
    @Body(new ZodValidationPipe(createInviteSchema)) body: CreateInviteInput,
  ): Promise<CreatedInviteResponse> {
    return this.invites.create(trainer, body.email);
  }

  /** GET /v1/invites?status= — convites do treinador, mais novos primeiro, por cursor. */
  @ApiOperation({ summary: 'Convites do treinador, mais novos primeiro' })
  @ApiZodQuery(listInvitesQuerySchema)
  @ApiPage('Página de convites (sem url)', inviteResponse)
  @Get()
  list(
    @CurrentUser() trainer: AuthenticatedUser,
    @Query(new ZodValidationPipe(listInvitesQuerySchema)) query: ListInvitesQuery,
  ): Promise<PageEnvelope<InviteResponse>> {
    return this.invites.list(trainer, query);
  }

  /** DELETE /v1/invites/:inviteId — revoga convite pendente. */
  @ApiOperation({ summary: 'Revoga convite pendente (repetir também responde 204)' })
  @ApiZodParam('inviteId', inviteIdSchema)
  @ApiNoContent('Convite revogado')
  @ApiErrors('NOT_FOUND', 'INVITE_USED', 'INVITE_EXPIRED')
  @Delete(':inviteId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(
    @CurrentUser() trainer: AuthenticatedUser,
    @Param('inviteId', new ZodValidationPipe(inviteIdSchema)) inviteId: string,
  ): Promise<void> {
    await this.invites.revoke(trainer, inviteId);
  }
}
