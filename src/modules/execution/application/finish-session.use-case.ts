import { Inject, Injectable } from '@nestjs/common';
import { OutboxWriter } from '../../../platform/outbox/index.js';
import { z } from 'zod';
import type { MutationContext, MutationEffect, MutationHandler } from './mutation.js';
import {
  EXECUTED_SESSION_REPOSITORY,
  type ExecutedSessionRepository,
} from './ports/executed-session.repository.js';
import { SESSION_FINISHED_HOOK, type SessionFinishedHook } from './ports/session-finished.hook.js';
import { SessionAccess } from './session-access.js';
import { sessionEffects } from './session-effects.js';
import { sessionFinishedEvent, sessionLateSyncedEvent } from './session-finished-event.js';

const payload = z.object({ sessionId: z.uuid(), rpe: z.number() });

/**
 * SESSION_FINISH: fecha a sessão (FK para a prescrita, RN05), grava os totais calculados no
 * servidor, chama o gancho da gamificação na mesma transação (num savepoint) e devolve o resumo.
 */
@Injectable()
export class FinishSessionUseCase implements MutationHandler<typeof payload> {
  readonly type = 'SESSION_FINISH';
  readonly payload = payload;

  constructor(
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    private readonly access: SessionAccess,
    @Inject(SESSION_FINISHED_HOOK) private readonly finished: SessionFinishedHook,
    private readonly outbox: OutboxWriter,
  ) {}

  async apply(ctx: MutationContext, input: z.infer<typeof payload>): Promise<MutationEffect> {
    const { session, plan } = await this.access.load(ctx, input.sessionId);
    const totals = session.finish({ at: ctx.occurredAt, rpe: input.rpe, plan, now: ctx.now });
    await this.sessions.save(ctx.tx, session);
    await this.outbox.append(ctx.tx, sessionFinishedEvent(session));
    const late = sessionLateSyncedEvent(session);
    if (late) await this.outbox.append(ctx.tx, late);
    const effects = await sessionEffects({ hook: this.finished, sessions: this.sessions }, ctx.tx, {
      sessionId: session.id,
      studentId: session.snapshot.studentId,
    });
    return {
      sessionSummary: { sessionId: session.id, ...totals, personalRecords: [], ...effects },
    };
  }
}
