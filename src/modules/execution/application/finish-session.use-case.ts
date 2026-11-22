import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { MutationContext, MutationEffect, MutationHandler } from './mutation.js';
import {
  EXECUTED_SESSION_REPOSITORY,
  type ExecutedSessionRepository,
} from './ports/executed-session.repository.js';
import { SessionAccess } from './session-access.js';

const payload = z.object({ sessionId: z.uuid(), rpe: z.number() });

/** SESSION_FINISH: fecha a sessão, grava os totais calculados no servidor e devolve o resumo. */
@Injectable()
export class FinishSessionUseCase implements MutationHandler<typeof payload> {
  readonly type = 'SESSION_FINISH';
  readonly payload = payload;

  constructor(
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    private readonly access: SessionAccess,
  ) {}

  async apply(ctx: MutationContext, input: z.infer<typeof payload>): Promise<MutationEffect> {
    const { session, plan } = await this.access.load(ctx, input.sessionId);
    const totals = session.finish({ at: ctx.occurredAt, rpe: input.rpe, plan, now: ctx.now });
    await this.sessions.save(ctx.tx, session);
    return {
      sessionSummary: {
        sessionId: session.id,
        ...totals,
        personalRecords: [],
        countedForGamification: null,
        notCountedReason: null,
        unlockedBadges: [],
        pendingConfirmations: [],
      },
    };
  }
}
