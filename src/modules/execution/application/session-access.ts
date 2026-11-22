import { Inject, Injectable } from '@nestjs/common';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import type { ExecutedSession } from '../domain/executed-session.js';
import { DeferredMutation, type MutationContext } from './mutation.js';
import {
  EXECUTED_SESSION_REPOSITORY,
  type ExecutedSessionRepository,
} from './ports/executed-session.repository.js';
import { SessionPlans, type ResolvedPlan } from './session-plans.js';

/**
 * Carrega a sessão da mutação: ainda não chegou é DEFERRED (o início vem antes na fila), de outro
 * aluno ou excluída é 404.
 */
@Injectable()
export class SessionAccess {
  constructor(
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    private readonly plans: SessionPlans,
  ) {}

  async load(
    ctx: MutationContext,
    sessionId: string,
  ): Promise<{ session: ExecutedSession } & ResolvedPlan> {
    const session = await this.sessions.findById(ctx.tx, sessionId);
    if (!session) throw new DeferredMutation();
    if (session.snapshot.studentId !== ctx.student.id || session.snapshot.deletedAt) {
      throw new NotFoundError('Sessão não encontrada.');
    }
    const resolved = await this.plans.resolve(ctx.student.id, session.snapshot.prescribedSessionId);
    if (!resolved) throw new NotFoundError('Sessão prescrita não encontrada.');
    return { session, ...resolved };
  }
}
