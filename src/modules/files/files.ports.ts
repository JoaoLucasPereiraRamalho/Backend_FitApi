import type { TransactionContext } from '../../platform/database/index.js';

/**
 * Registro de leitura de dado de saúde (RNF05, LGPD), que pertence a students; files não o
 * importa (matriz da ESTRUTURA.md), então a composição em app-ports.module.ts liga a porta.
 */
export interface HealthReadLog {
  recordRead(
    tx: TransactionContext,
    read: { studentId: string; readerId: string; resourceId: string },
  ): Promise<void>;
}

export const HEALTH_READ_LOG = Symbol('HEALTH_READ_LOG');
