import { Logger } from '@nestjs/common';
import { withSavepoint, type TransactionContext } from '../../../platform/database/index.js';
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
  hook: SessionFinishedHook,
  tx: TransactionContext,
  sessionId: string,
): Promise<SessionEffects> {
  try {
    return await withSavepoint(tx, 'session_finished_hook', () =>
      hook.onSessionFinished(tx, sessionId),
    );
  } catch (error) {
    logger.error({ err: error, sessionId }, 'gamificação falhou; o recálculo fica para o worker');
    return NOT_EVALUATED;
  }
}
