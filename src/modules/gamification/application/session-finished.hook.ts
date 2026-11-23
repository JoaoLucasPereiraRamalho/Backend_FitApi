import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { SessionEffects, SessionFinishedHook } from '../../execution/index.js';
import { RecalculateStudentGamificationUseCase } from './recalculate-student-gamification.use-case.js';

/**
 * Implementação do gancho de execution: recalcula o aluno na transação da finalização, para o
 * resumo já voltar com o resultado (RNF07).
 */
@Injectable()
export class GamificationSessionHook implements SessionFinishedHook {
  constructor(private readonly recalculation: RecalculateStudentGamificationUseCase) {}

  async onSessionFinished(
    tx: TransactionContext,
    session: { sessionId: string; studentId: string },
  ): Promise<SessionEffects> {
    const outcome = await this.recalculation.inTransaction(tx, session.studentId);
    const evaluation = outcome.evaluations.find((e) => e.sessionId === session.sessionId);
    return {
      countedForGamification: evaluation?.counted ?? null,
      notCountedReason: evaluation?.reason ?? null,
      lateAccepted:
        !evaluation || evaluation.lateSync === 'ON_TIME'
          ? null
          : evaluation.lateSync === 'LATE_ACCEPTED',
      unlockedBadges: outcome.unlocked.map((badge) => ({
        key: badge.key,
        name: badge.name,
        icon: badge.icon,
        unlockedAt: badge.unlockedAt.toISOString(),
      })),
      pendingConfirmations: [],
    };
  }
}
