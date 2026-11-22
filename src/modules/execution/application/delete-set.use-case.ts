import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { MutationContext, MutationEffect, MutationHandler } from './mutation.js';
import {
  EXECUTED_SESSION_REPOSITORY,
  type ExecutedSessionRepository,
} from './ports/executed-session.repository.js';
import { SessionAccess } from './session-access.js';
import { OutboxWriter } from '../../../platform/outbox/index.js';
import { sessionCorrectedEvent } from './session-finished-event.js';

const payload = z.object({ sessionId: z.uuid(), setId: z.uuid() });

/** SET_DELETE: apaga uma série registrada; em sessão finalizada, só na janela de edição. */
@Injectable()
export class DeleteSetUseCase implements MutationHandler<typeof payload> {
  readonly type = 'SET_DELETE';
  readonly payload = payload;

  constructor(
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    private readonly access: SessionAccess,
    private readonly outbox: OutboxWriter,
  ) {}

  async apply(ctx: MutationContext, input: z.infer<typeof payload>): Promise<MutationEffect> {
    const { session, plan } = await this.access.load(ctx, input.sessionId);
    session.deleteSet(input.setId, plan, ctx);
    await this.sessions.save(ctx.tx, session);
    if (!session.inProgress) await this.outbox.append(ctx.tx, sessionCorrectedEvent(session));
    return {};
  }
}
