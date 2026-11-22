import { Logger } from '@nestjs/common';
import { withSavepoint, type TransactionContext } from '../../../platform/database/index.js';
import type { ExecutedSessionRepository } from './ports/executed-session.repository.js';
import {
  NOT_EVALUATED,
  type SessionEffects,
  type SessionFinishedHook,
} from './ports/session-finished.hook.js';

const logger = new Logger('SessionFinishedHook');

/**
 * Chama o gancho da gamificação na transação da finalização (RNF07), isolado num savepoint: se a
 * gamificação falhar, a sessão continua gravada e sem avaliação, e o recálculo acontece depois no
 * worker, a partir do evento SessionFinished gravado na mesma transação.
 */
export async function sessionEffects(
  deps: { hook: SessionFinishedHook; sessions: ExecutedSessionRepository },
  tx: TransactionContext,
  session: { sessionId: string; studentId: string },
): Promise<SessionEffects> {
  try {
    return await withSavepoint(tx, 'session_finished_hook', async () => {
      const effects = await deps.hook.onSessionFinished(tx, session);
      if (effects.countedForGamification !== null) {
        await deps.sessions.recordGamificationResult(tx, session.sessionId, {
          counted: effects.countedForGamification,
          reason: effects.notCountedReason,
        });
      }
      return effects;
    });
  } catch (error) {
    logger.error(
      { err: error, sessionId: session.sessionId },
      'gamificação falhou; o recálculo fica para o worker',
    );
    return NOT_EVALUATED;
  }
}
