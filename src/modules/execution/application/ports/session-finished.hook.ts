import type { TransactionContext } from '../../../../platform/database/index.js';

/** O que a gamificação decide sobre a sessão finalizada (RN06 a RN10). */
export interface SessionEffects {
  countedForGamification: boolean | null;
  notCountedReason: string | null;
  /** Sessão recebida depois da semana dela: true se ainda contou (janela), false se não; null se a tempo. */
  lateAccepted: boolean | null;
  unlockedBadges: { key: string; name: string; icon: string; unlockedAt: string }[];
  pendingConfirmations: unknown[];
}

/**
 * Chamado na mesma transação do SESSION_FINISH (RNF07), para o resumo já voltar com o resultado.
 * execution define a porta e gamification a implementa (ligação em app-ports.module.ts), sem que
 * execution importe gamification (ESTRUTURA.md, seção 5).
 */
export interface SessionFinishedHook {
  onSessionFinished(
    tx: TransactionContext,
    session: { sessionId: string; studentId: string },
  ): Promise<SessionEffects>;
}

export const SESSION_FINISHED_HOOK = Symbol('SESSION_FINISHED_HOOK');

/** Sessão sem avaliação: a gamificação ainda não respondeu (ou falhou e o worker recalcula). */
export const NOT_EVALUATED: SessionEffects = {
  countedForGamification: null,
  notCountedReason: null,
  lateAccepted: null,
  unlockedBadges: [],
  pendingConfirmations: [],
};
