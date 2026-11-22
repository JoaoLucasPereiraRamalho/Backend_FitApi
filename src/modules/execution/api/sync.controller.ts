import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { ApiData, ApiZodBody, ZodValidationPipe } from '../../../shared-kernel/http/index.js';
import {
  PushMutationsUseCase,
  type MutationResult,
} from '../application/push-mutations.use-case.js';
import { syncPushResponse } from './schemas/responses.schema.js';
import { syncPushSchema, type SyncPushBody } from './schemas/sync-push.schema.js';

@ApiTags('execution')
@Roles('STUDENT')
@Controller('sync')
export class SyncController {
  constructor(private readonly push: PushMutationsUseCase) {}

  /** POST /v1/sync/push */
  @ApiOperation({
    summary: 'Envia mutações da execução em lote (idempotente por clientMutationId)',
  })
  @ApiZodBody(syncPushSchema)
  @ApiData(200, 'Resultado de cada mutação, na ordem do lote', syncPushResponse)
  @Post('push')
  @HttpCode(HttpStatus.OK)
  async pushMutations(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(syncPushSchema)) body: SyncPushBody,
  ): Promise<{ results: MutationResult[] }> {
    return { results: await this.push.execute(user.id, body) };
  }
}
