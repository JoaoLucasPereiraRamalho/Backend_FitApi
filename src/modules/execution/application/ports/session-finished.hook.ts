import type { TransactionContext } from '../../../../platform/database/index.js';

/** O que a gamificação decide sobre a sessão finalizada (RN06 a RN10). */
export interface SessionEffects {
  countedForGamification: boolean | null;
  notCountedReason: string | null;
  unlockedBadges: { key: string; name: string; icon: string; unlockedAt: string }[];
  pendingConfirmations: unknown[];
}

/**
 * Chamado na mesma transação do SESSION_FINISH (RNF07), para o resumo já voltar com o resultado.
 * execution define a porta e gamification a implementa (ligação em app-ports.module.ts), sem que
 * execution importe gamification (ESTRUTURA.md, seção 5).
 */
export interface SessionFinishedHook {
  onSessionFinished(tx: TransactionContext, sessionId: string): Promise<SessionEffects>;
}

export const SESSION_FINISHED_HOOK = Symbol('SESSION_FINISHED_HOOK');

/** Até a gamificação existir (Sprint 7): a sessão não é avaliada. */
export const NOT_EVALUATED: SessionEffects = {
  countedForGamification: null,
  notCountedReason: null,
  unlockedBadges: [],
  pendingConfirmations: [],
};
