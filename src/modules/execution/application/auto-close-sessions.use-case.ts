import { Inject, Injectable } from '@nestjs/common';
import { OutboxWriter } from '../../../platform/outbox/index.js';
import { CLOCK, type Clock } from '../../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../../platform/database/index.js';
import { IdentityQueries } from '../../identity/index.js';
import {
  EXECUTED_SESSION_REPOSITORY,
  type ExecutedSessionRepository,
} from './ports/executed-session.repository.js';
import { SESSION_FINISHED_HOOK, type SessionFinishedHook } from './ports/session-finished.hook.js';
import { sessionEffects } from './session-effects.js';
import { sessionFinishedEvent, sessionLateSyncedEvent } from './session-finished-event.js';
import { SessionPlans } from './session-plans.js';

const BATCH = 100;
const HOUR_MS = 3_600_000;

/**
 * Fecha as sessões em andamento sem atividade há sessionAutoCloseInactivityHours: ficam com o
 * que foi registrado, terminam no último registro e sem esforço percebido (closedBy SYSTEM).
 * Cada sessão na sua transação, com a linha travada: uma série que chega ao mesmo tempo ganha a
 * vez ou faz a sessão deixar de estar parada. Idempotente (o pg-boss entrega pelo menos uma vez).
 */
@Injectable()
export class AutoCloseSessionsUseCase {
  constructor(
    private readonly uow: UnitOfWork,
    @Inject(EXECUTED_SESSION_REPOSITORY) private readonly sessions: ExecutedSessionRepository,
    @Inject(SESSION_FINISHED_HOOK) private readonly finished: SessionFinishedHook,
    private readonly plans: SessionPlans,
    private readonly identity: IdentityQueries,
    private readonly outbox: OutboxWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<number> {
    const now = this.clock.now();
    const { sessionAutoCloseInactivityHours: hours } = await this.identity.getExecutionSettings();
    const idleSince = new Date(now.getTime() - hours * HOUR_MS);
    let closed = 0;
    for (;;) {
      const stale = await this.uow.run((tx) => this.sessions.staleInProgress(tx, idleSince, BATCH));
      let closedNow = 0;
      for (const candidate of stale) {
        if (await this.closeOne(candidate, now, hours)) closedNow += 1;
      }
      closed += closedNow;
      if (stale.length < BATCH || closedNow === 0) return closed;
    }
  }

  private async closeOne(
    candidate: { id: string; studentId: string },
    now: Date,
    hours: number,
  ): Promise<boolean> {
    return this.uow.run(async (tx) => {
      const session = await this.sessions.findInProgressForStudent(tx, candidate.studentId);
      if (!session || session.id !== candidate.id) return false;
      const resolved = await this.plans.resolve(
        candidate.studentId,
        session.snapshot.prescribedSessionId,
      );
      if (!resolved || !session.autoClose(now, hours, resolved.plan)) return false;
      await this.sessions.save(tx, session);
      await this.outbox.append(tx, sessionFinishedEvent(session));
      const late = sessionLateSyncedEvent(session);
      if (late) await this.outbox.append(tx, late);
      await sessionEffects({ hook: this.finished, sessions: this.sessions }, tx, {
        sessionId: session.id,
        studentId: session.snapshot.studentId,
      });
      return true;
    });
  }
}
