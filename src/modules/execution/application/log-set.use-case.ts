import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import type { MutationContext, MutationEffect, MutationHandler } from './mutation.js';
import {
  EXECUTED_SESSION_REPOSITORY,
  type ExecutedSessionRepository,
} from './ports/executed-session.repository.js';
import { SessionAccess } from './session-access.js';
import { OutboxWriter } from '../../../platform/outbox/index.js';
import { sessionCorrectedEvent } from './session-finished-event.js';

const payload = z.object({
  sessionId: z.uuid(),
  setId: z.uuid(),
  prescribedItemId: z.uuid(),
  exerciseId: z.uuid(),
  setNumber: z.int(),
  loadKg: z.number(),
  reps: z.number(),
  actualRestSeconds: z.int().nullable().default(null),
  isExtra: z.boolean().default(false),
  completedAt: z.iso.datetime(),
});

/**
 * SET_UPSERT: registra a série ou corrige uma já registrada (mesmo setId). Em sessão finalizada,
 * só dentro da janela de edição, e os totais são refeitos.
 */
@Injectable()
export class LogSetUseCase implements MutationHandler<typeof payload> {
  readonly type = 'SET_UPSERT';
  readonly payload = payload;

  constructor(
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    private readonly access: SessionAccess,
    private readonly outbox: OutboxWriter,
  ) {}

  async apply(ctx: MutationContext, input: z.infer<typeof payload>): Promise<MutationEffect> {
    const { session, plan } = await this.access.load(ctx, input.sessionId);
    const owner = await this.sessions.sessionIdOfSet(ctx.tx, input.setId);
    if (owner !== null && owner !== session.id) throw new NotFoundError('Série não encontrada.');
    session.upsertSet(
      {
        id: input.setId,
        prescribedItemId: input.prescribedItemId,
        exerciseId: input.exerciseId,
        setNumber: input.setNumber,
        loadKg: input.loadKg,
        reps: input.reps,
        actualRestSeconds: input.actualRestSeconds,
        isExtra: input.isExtra,
        completedAt: new Date(input.completedAt),
      },
      plan,
      ctx,
    );
    await this.sessions.save(ctx.tx, session);
    if (!session.inProgress) await this.outbox.append(ctx.tx, sessionCorrectedEvent(session));
    return {};
  }
}
