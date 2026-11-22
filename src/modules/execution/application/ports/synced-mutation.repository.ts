import type { TransactionContext } from '../../../../platform/database/index.js';

export type MutationType =
  | 'SESSION_START'
  | 'SET_UPSERT'
  | 'SET_DELETE'
  | 'EXERCISE_NOTE'
  | 'EXERCISE_SUBSTITUTE'
  | 'EXERCISE_SKIP'
  | 'SESSION_FINISH'
  | 'SESSION_DELETE'
  | 'BODY_MEASUREMENT_ADD'
  | 'MESSAGE_SEND';

export interface MutationKey {
  clientMutationId: string;
  userId: string;
  deviceId: string;
  type: MutationType;
  result: 'APPLIED' | 'REJECTED';
  errorCode: string | null;
  occurredAt: Date;
  receivedAt: Date;
}

/** Chaves de idempotência do /sync/push (tabela synced_mutations). */
export interface SyncedMutationRepository {
  /**
   * Grava a chave; false se ela já existia (a mutação já foi processada). Duas cópias do mesmo
   * lote ao mesmo tempo: a segunda espera o commit da primeira no índice único e recebe false.
   */
  record(tx: TransactionContext, key: MutationKey): Promise<boolean>;
}

export const SYNCED_MUTATION_REPOSITORY = Symbol('SYNCED_MUTATION_REPOSITORY');
