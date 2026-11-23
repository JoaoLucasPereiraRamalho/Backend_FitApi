import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { RecurringJob } from '../../platform/queue/index.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/index.js';
import { SystemSettingsRepository } from './system-settings.repository.js';

const DAY_MS = 86_400_000;

/**
 * Retenção de identity (docs/privacy/data-map.md), uma vez por dia: sessões encerradas ou
 * vencidas há mais de `retentionSessionsDays` (os refresh tokens caem junto), links de e-mail
 * usados ou vencidos há mais de `retentionUserTokensDays` e exportações de dados vencidas (o
 * arquivo sai do armazenamento antes da linha).
 */
@Injectable()
export class RetentionCleanupJob implements RecurringJob {
  readonly name = 'identity-retention';
  readonly cron = '15 3 * * *';

  constructor(
    private readonly uow: UnitOfWork,
    private readonly settings: SystemSettingsRepository,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async run(): Promise<{ sessions: number; tokens: number; exports: number }> {
    const now = this.clock.now();
    const expired = await this.uow.run((tx) =>
      tx.dataExport.findMany({
        where: { expiresAt: { lte: now } },
        select: { id: true, fileKey: true },
      }),
    );
    for (const row of expired) if (row.fileKey) await this.storage.delete(row.fileKey);

    return this.uow.run(async (tx) => {
      const sessionDays = await this.settings.getPositiveInt(tx, 'retentionSessionsDays');
      const tokenDays = await this.settings.getPositiveInt(tx, 'retentionUserTokensDays');
      const sessionCutoff = new Date(now.getTime() - sessionDays * DAY_MS);
      const tokenCutoff = new Date(now.getTime() - tokenDays * DAY_MS);
      const sessions = await tx.loginSession.deleteMany({
        where: {
          OR: [{ revokedAt: { lt: sessionCutoff } }, { expiresAt: { lt: sessionCutoff } }],
        },
      });
      const tokens = await tx.userToken.deleteMany({
        where: { OR: [{ usedAt: { lt: tokenCutoff } }, { expiresAt: { lt: tokenCutoff } }] },
      });
      const exports = await tx.dataExport.deleteMany({
        where: { id: { in: expired.map((row) => row.id) } },
      });
      return { sessions: sessions.count, tokens: tokens.count, exports: exports.count };
    });
  }
}
