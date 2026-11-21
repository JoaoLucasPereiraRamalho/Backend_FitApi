import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiData, ApiErrors, ApiZodQuery } from '../../shared-kernel/http/index.js';
import { resolvedInviteResponse } from './schemas/responses.schema.js';
import { Controller, Get, Query } from '@nestjs/common';
import { InviteLookupRateLimit } from '../../platform/rate-limit/index.js';
import { Public } from '../../shared-kernel/auth/index.js';
import { ZodValidationPipe } from '../../shared-kernel/http/index.js';
import type { ResolvedInviteResponse } from './invite.mapper.js';
import { InvitesService } from './invites.service.js';
import { resolveInviteQuerySchema, type ResolveInviteQuery } from './schemas/invites.schema.js';

/** Separado do InvitesController, que é só de treinador: este é público. */
@ApiTags('invites')
@Public()
@Controller('invites')
export class InviteLookupController {
  constructor(private readonly invites: InvitesService) {}

  /**
   * GET /v1/invites/resolve?token=... ou ?code=... — quem convidou, para o app mostrar antes do
   * cadastro ou do aceite. Limite de taxa próprio, porque o código é curto.
   */
  @ApiOperation({ summary: 'Quem convidou, antes do cadastro ou do aceite (público)' })
  @ApiZodQuery(resolveInviteQuerySchema)
  @ApiData(200, 'Convite válido', resolvedInviteResponse)
  @ApiErrors('NOT_FOUND', 'INVITE_EXPIRED', 'INVITE_REVOKED', 'INVITE_USED')
  @InviteLookupRateLimit()
  @Get('resolve')
  resolve(
    @Query(new ZodValidationPipe(resolveInviteQuerySchema)) query: ResolveInviteQuery,
  ): Promise<ResolvedInviteResponse> {
    return this.invites.resolve(query);
  }
}
