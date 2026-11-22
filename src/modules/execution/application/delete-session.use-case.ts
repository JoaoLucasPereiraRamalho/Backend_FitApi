import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import {
  DeferredMutation,
  type MutationContext,
  type MutationEffect,
  type MutationHandler,
} from './mutation.js';
import {
  EXECUTED_SESSION_REPOSITORY,
  type ExecutedSessionRepository,
} from './ports/executed-session.repository.js';
import { OutboxWriter } from '../../../platform/outbox/index.js';
import { sessionCorrectedEvent } from './session-finished-event.js';

const payload = z.object({ sessionId: z.uuid() });

/** SESSION_DELETE: some do histórico; finalizada, só dentro da janela de edição. */
@Injectable()
export class DeleteSessionUseCase implements MutationHandler<typeof payload> {
  readonly type = 'SESSION_DELETE';
  readonly payload = payload;

  constructor(
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    private readonly outbox: OutboxWriter,
  ) {}

  async apply(ctx: MutationContext, input: z.infer<typeof payload>): Promise<MutationEffect> {
    const session = await this.sessions.findById(ctx.tx, input.sessionId);
    if (!session) throw new DeferredMutation();
    if (session.snapshot.studentId !== ctx.student.id) throw new NotFoundError();
    if (session.snapshot.deletedAt) return {};
    session.delete(ctx);
    await this.sessions.save(ctx.tx, session);
    if (session.snapshot.status === 'FINISHED') {
      await this.outbox.append(ctx.tx, sessionCorrectedEvent(session));
    }
    return {};
  }
}
