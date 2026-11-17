import { Body, Controller, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ZodValidationPipe } from '../../../shared-kernel/http/index.js';
import { PushMutationsService, type MutationResult } from './push-mutations.service.js';
import { studentHeaderSchema, syncPushSchema, type SyncPushInput } from './sync-push.schema.js';

/**
 * POST /v1/sync/push do spike. Ainda não há autenticação (FT-10): o aluno vem do cabeçalho
 * X-Student-Id. Sempre 200 quando o lote é processado; o resultado de cada mutação vai no corpo.
 */
@Controller('sync')
export class SyncController {
  constructor(private readonly pushMutations: PushMutationsService) {}

  @Post('push')
  @HttpCode(HttpStatus.OK)
  async push(
    @Headers('x-student-id') rawStudentId: unknown,
    @Body(new ZodValidationPipe(syncPushSchema)) body: SyncPushInput,
  ): Promise<{ results: MutationResult[]; nextPullCursor: null }> {
    const studentId = studentHeaderSchema.parse(rawStudentId);
    const results = await this.pushMutations.execute(studentId, body);
    return { results, nextPullCursor: null };
  }
}
