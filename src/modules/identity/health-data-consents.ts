import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../platform/database/index.js';
import { ConsentsRepository } from './consents.repository.js';
import { SystemSettingsRepository } from './system-settings.repository.js';

/**
 * Consentimento específico para dado de saúde (LGPD, art. 11), separado do aceite dos termos.
 * API pública para o módulo students, que abre a transação. A versão registrada é a da política
 * de privacidade vigente, que descreve o tratamento desses dados.
 */
@Injectable()
export class HealthDataConsents {
  constructor(
    private readonly consents: ConsentsRepository,
    private readonly settings: SystemSettingsRepository,
  ) {}

  async hasActive(tx: TransactionContext, userId: string): Promise<boolean> {
    return (await this.consents.findActive(tx, userId, 'HEALTH_DATA')) !== null;
  }

  async grant(tx: TransactionContext, input: { id: string; userId: string; now: Date }) {
    const version = await this.settings.getString(tx, 'privacyPolicyVersion');
    await this.consents.createMany(tx, [
      { id: input.id, userId: input.userId, type: 'HEALTH_DATA', version, grantedAt: input.now },
    ]);
  }
}
