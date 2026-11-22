import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiZodBody,
  ApiZodQuery,
  ZodValidationPipe,
} from '../../../shared-kernel/http/index.js';
import { SyncPullQuery as PullQuery, type SyncPullView } from '../application/sync-pull.query.js';
import {
  PushMutationsUseCase,
  type MutationResult,
} from '../application/push-mutations.use-case.js';
import { syncPullResponse, syncPushResponse } from './schemas/responses.schema.js';
import {
  syncPullQuerySchema,
  syncPushSchema,
  type SyncPullQuery,
  type SyncPushBody,
} from './schemas/sync-push.schema.js';

@ApiTags('execution')
@Roles('STUDENT')
@Controller('sync')
export class SyncController {
  constructor(
    private readonly push: PushMutationsUseCase,
    private readonly pull: PullQuery,
  ) {}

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

  /** GET /v1/sync/pull?cursor= */
  @ApiOperation({ summary: 'Mudanças do servidor desde o cursor (sem cursor: estado inicial)' })
  @ApiZodQuery(syncPullQuerySchema)
  @ApiData(200, 'Estado e mudanças; nextPullCursor para a próxima chamada', syncPullResponse)
  @Get('pull')
  pullChanges(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(syncPullQuerySchema)) query: SyncPullQuery,
  ): Promise<SyncPullView> {
    return this.pull.execute(user.id, query.cursor);
  }
}
