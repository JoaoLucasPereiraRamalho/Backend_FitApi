import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import { localDateOf } from '../../../shared-kernel/time/index.js';
import { ActiveSessionExistsError } from '../domain/errors.js';
import { ExecutedSession } from '../domain/executed-session.js';
import type { MutationContext, MutationEffect, MutationHandler } from './mutation.js';
import {
  EXECUTED_SESSION_REPOSITORY,
  type ExecutedSessionRepository,
} from './ports/executed-session.repository.js';
import { SessionPlans } from './session-plans.js';

const payload = z.object({ sessionId: z.uuid(), prescribedSessionId: z.uuid() });

/**
 * SESSION_START: cria a sessão com o id do aparelho, apontando para a sessão prescrita (RN05). O
 * dia local é o do início, no fuso do aluno (ERS 5.5). Uma em andamento por aluno.
 */
@Injectable()
export class StartSessionUseCase implements MutationHandler<typeof payload> {
  readonly type = 'SESSION_START';
  readonly payload = payload;

  constructor(
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    private readonly plans: SessionPlans,
  ) {}

  async apply(ctx: MutationContext, input: z.infer<typeof payload>): Promise<MutationEffect> {
    const existing = await this.sessions.findById(ctx.tx, input.sessionId);
    if (existing) {
      if (existing.snapshot.studentId !== ctx.student.id) throw new NotFoundError();
      return {};
    }
    const resolved = await this.plans.resolve(ctx.student.id, input.prescribedSessionId);
    if (!resolved) throw new NotFoundError('Sessão prescrita não encontrada.');
    const active = await this.sessions.findInProgressForStudent(ctx.tx, ctx.student.id);
    if (active) throw new ActiveSessionExistsError(active.id);

    const session = ExecutedSession.start({
      id: input.sessionId,
      studentId: ctx.student.id,
      plan: resolved.plan,
      startedAt: ctx.occurredAt,
      timezone: ctx.student.timezone,
      localDate: localDateOf(ctx.occurredAt, ctx.student.timezone),
      now: ctx.now,
    });
    await this.sessions.save(ctx.tx, session);
    return {};
  }
}
