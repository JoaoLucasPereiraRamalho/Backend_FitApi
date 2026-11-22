import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { MutationContext, MutationEffect, MutationHandler } from './mutation.js';
import {
  EXECUTED_SESSION_REPOSITORY,
  type ExecutedSessionRepository,
} from './ports/executed-session.repository.js';
import { SessionAccess } from './session-access.js';

const payload = z.object({ sessionId: z.uuid(), setId: z.uuid() });

/** SET_DELETE: apaga uma série registrada; em sessão finalizada, só na janela de edição. */
@Injectable()
export class DeleteSetUseCase implements MutationHandler<typeof payload> {
  readonly type = 'SET_DELETE';
  readonly payload = payload;

  constructor(
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    private readonly access: SessionAccess,
  ) {}

  async apply(ctx: MutationContext, input: z.infer<typeof payload>): Promise<MutationEffect> {
    const { session, plan } = await this.access.load(ctx, input.sessionId);
    session.deleteSet(input.setId, plan, ctx);
    await this.sessions.save(ctx.tx, session);
    return {};
  }
}
