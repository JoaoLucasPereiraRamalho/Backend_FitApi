import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { UnitOfWork } from '../../platform/database/index.js';
import { OutboxWriter } from '../../platform/outbox/index.js';
import type { QueuedJob } from '../../platform/queue/index.js';
import { weekStartOf } from '../../shared-kernel/time/index.js';
import type { LocalDate } from '../../shared-kernel/types/index.js';
import { RecalculateStudentGamificationUseCase } from './application/recalculate-student-gamification.use-case.js';
import { GAMIFICATION_UPDATED, type GamificationUpdatedPayload } from './domain/events.js';
import { LATE_SYNC_RECALC } from './infrastructure/recalculation-requests.js';

const data = z.object({ studentId: z.uuid(), sessionId: z.uuid(), localDate: z.iso.date() });

/**
 * Sessão sincronizada depois da semana dela: recalcula o aluno (a semana antiga reabre se a
 * sessão ainda está na janela; fora dela nada muda) e avisa os clientes que o estado mudou. O
 * gancho da finalização já recalculou na hora; aqui o resultado é confirmado no worker e publicado.
 */
@Injectable()
export class LateSyncRecalcJob implements QueuedJob {
  readonly name = LATE_SYNC_RECALC;
  readonly retryLimit = 5;
  readonly retryDelaySeconds = 30;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly recalculation: RecalculateStudentGamificationUseCase,
    private readonly outbox: OutboxWriter,
  ) {}

  async run(payload: unknown): Promise<void> {
    const request = data.parse(payload);
    await this.uow.run(async (tx) => {
      const outcome = await this.recalculation.inTransaction(tx, request.studentId);
      const event: GamificationUpdatedPayload = {
        studentId: request.studentId,
        reason: 'LATE_SYNC',
        weekStart: weekStartOf(request.localDate as LocalDate),
        currentStreak: outcome.state.currentStreak,
      };
      await this.outbox.append(tx, { type: GAMIFICATION_UPDATED, payload: event });
    });
  }
}
