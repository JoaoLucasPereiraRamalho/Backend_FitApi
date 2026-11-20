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

@Roles('TRAINER')
@Controller('invites')
export class InvitesController {
  constructor(private readonly invites: InvitesService) {}

  /** POST /v1/invites — link, código e QR; com `email`, o convite também vai por e-mail. */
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
  @Get()
  list(
    @CurrentUser() trainer: AuthenticatedUser,
    @Query(new ZodValidationPipe(listInvitesQuerySchema)) query: ListInvitesQuery,
  ): Promise<PageEnvelope<InviteResponse>> {
    return this.invites.list(trainer, query);
  }

  /** DELETE /v1/invites/:inviteId — revoga convite pendente. */
  @Delete(':inviteId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(
    @CurrentUser() trainer: AuthenticatedUser,
    @Param('inviteId', new ZodValidationPipe(inviteIdSchema)) inviteId: string,
  ): Promise<void> {
    await this.invites.revoke(trainer, inviteId);
  }
}
