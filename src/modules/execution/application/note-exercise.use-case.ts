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
  text: z.string().max(2000),
});

/** EXERCISE_NOTE: observação do aluno para o treinador; texto vazio apaga. */
@Injectable()
export class NoteExerciseUseCase implements MutationHandler<typeof payload> {
  readonly type = 'EXERCISE_NOTE';
  readonly payload = payload;

  constructor(
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    private readonly access: SessionAccess,
  ) {}

  async apply(ctx: MutationContext, input: z.infer<typeof payload>): Promise<MutationEffect> {
    const { session, plan } = await this.access.load(ctx, input.sessionId);
    session.note(input.prescribedItemId, input.text, plan, ctx);
    await this.sessions.save(ctx.tx, session);
    return {};
  }
}
