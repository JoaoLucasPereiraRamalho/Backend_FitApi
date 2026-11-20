import { Controller, Get, Query } from '@nestjs/common';
import { InviteLookupRateLimit } from '../../platform/rate-limit/index.js';
import { Public } from '../../shared-kernel/auth/index.js';
import { ZodValidationPipe } from '../../shared-kernel/http/index.js';
import type { ResolvedInviteResponse } from './invite.mapper.js';
import { InvitesService } from './invites.service.js';
import { resolveInviteQuerySchema, type ResolveInviteQuery } from './schemas/invites.schema.js';

/** Separado do InvitesController, que é só de treinador: este é público. */
@Public()
@Controller('invites')
export class InviteLookupController {
  constructor(private readonly invites: InvitesService) {}

  /**
   * GET /v1/invites/resolve?token=... ou ?code=... — quem convidou, para o app mostrar antes do
   * cadastro ou do aceite. Limite de taxa próprio, porque o código é curto.
   */
  @InviteLookupRateLimit()
  @Get('resolve')
  resolve(
    @Query(new ZodValidationPipe(resolveInviteQuerySchema)) query: ResolveInviteQuery,
  ): Promise<ResolvedInviteResponse> {
    return this.invites.resolve(query);
  }
}
