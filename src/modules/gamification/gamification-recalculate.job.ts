import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { QueuedJob } from '../../platform/queue/index.js';
import { RecalculateStudentGamificationUseCase } from './application/recalculate-student-gamification.use-case.js';
import { GAMIFICATION_RECALCULATE } from './infrastructure/recalculation-requests.js';

const data = z.object({ studentId: z.uuid() });

/**
 * Recálculo de um aluno no worker, pedido pelos eventos de execution. Um por aluno por vez
 * (singletonKey); falha tenta de novo com espera crescente e, esgotadas as tentativas, vai para a
 * dead letter. Idempotente: recalcula a partir dos fatos.
 */
@Injectable()
export class GamificationRecalculateJob implements QueuedJob {
  readonly name = GAMIFICATION_RECALCULATE;
  readonly retryLimit = 5;
  readonly retryDelaySeconds = 30;

  constructor(private readonly recalculation: RecalculateStudentGamificationUseCase) {}

  async run(payload: unknown): Promise<void> {
    await this.recalculation.execute(data.parse(payload).studentId);
  }
}
