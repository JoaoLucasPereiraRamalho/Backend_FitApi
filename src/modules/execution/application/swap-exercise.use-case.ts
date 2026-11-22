import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { MutationContext, MutationEffect, MutationHandler } from './mutation.js';
import {
  EXECUTED_SESSION_REPOSITORY,
  type ExecutedSessionRepository,
} from './ports/executed-session.repository.js';
import { SessionAccess } from './session-access.js';

const payload = z.object({
  sessionId: z.uuid(),
  prescribedItemId: z.uuid(),
  substituteExerciseId: z.uuid(),
});

/**
 * EXERCISE_SUBSTITUTE: troca só por uma alternativa aprovada (base ou de quem prescreveu); a
 * troca fica registrada no item executado, para a auditoria do treinador.
 */
@Injectable()
export class SwapExerciseUseCase implements MutationHandler<typeof payload> {
  readonly type = 'EXERCISE_SUBSTITUTE';
  readonly payload = payload;

  constructor(
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    private readonly access: SessionAccess,
  ) {}

  async apply(ctx: MutationContext, input: z.infer<typeof payload>): Promise<MutationEffect> {
    const { session, plan } = await this.access.load(ctx, input.sessionId);
    session.substitute(input.prescribedItemId, input.substituteExerciseId, plan, ctx.now);
    await this.sessions.save(ctx.tx, session);
    return {};
  }
}
