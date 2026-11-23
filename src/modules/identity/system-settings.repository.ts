import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../platform/database/index.js';

export type LegalTextSetting = 'termsOfUseVersion' | 'privacyPolicyVersion';
export type PositiveIntSetting =
  | 'loginMaxFailedAttempts'
  | 'loginLockoutMinutes'
  | 'dataExportCooldownHours'
  | 'dataExportRetentionDays'
  | 'accountDeletionGraceDays'
  | 'retentionSessionsDays'
  | 'retentionUserTokensDays';

export class MissingSystemSettingError extends Error {
  constructor(key: string) {
    super(`Parâmetro ${key} ausente em system_settings; rode o seed (pnpm db:seed).`);
    this.name = 'MissingSystemSettingError';
  }
}

/** Leitura de system_settings (a tabela é de identity, que também expõe GET /config). */
@Injectable()
export class SystemSettingsRepository {
  /**
   * Sem valor padrão no código: registrar consentimento com uma versão inventada seria pior
   * que recusar o cadastro com 500 e o motivo no log.
   */
  async getString(tx: TransactionContext, key: LegalTextSetting): Promise<string> {
    const row = await tx.systemSetting.findUnique({ where: { key } });
    if (typeof row?.value !== 'string' || row.value === '') {
      throw new MissingSystemSettingError(key);
    }
    return row.value;
  }

  async getPositiveInt(tx: TransactionContext, key: PositiveIntSetting): Promise<number> {
    const row = await tx.systemSetting.findUnique({ where: { key } });
    if (typeof row?.value !== 'number' || !Number.isInteger(row.value) || row.value < 1) {
      throw new MissingSystemSettingError(key);
    }
    return row.value;
  }

  /** Valores crus das chaves pedidas, numa consulta; chave ausente simplesmente não aparece. */
  async getValues(
    tx: TransactionContext,
    keys: readonly string[],
  ): Promise<Record<string, unknown>> {
    const rows = await tx.systemSetting.findMany({ where: { key: { in: [...keys] } } });
    return Object.fromEntries(rows.map((row) => [row.key, row.value]));
  }
}
