import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { RecurringJob } from '../../platform/queue/index.js';
import { IdentityQueries } from '../identity/index.js';

const DAY_MS = 86_400_000;

/** Uma vez por dia, apaga as notificações lidas há mais de `retentionReadNotificationsDays`. */
@Injectable()
export class NotificationsRetentionJob implements RecurringJob {
  readonly name = 'notifications-retention';
  readonly cron = '45 3 * * *';

  constructor(
    private readonly uow: UnitOfWork,
    private readonly identity: IdentityQueries,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async run(): Promise<number> {
    const { retentionReadNotificationsDays: days } =
      await this.identity.getNotificationRetentionSettings();
    const cutoff = new Date(this.clock.now().getTime() - days * DAY_MS);
    const { count } = await this.uow.run((tx) =>
      tx.notification.deleteMany({ where: { readAt: { lt: cutoff } } }),
    );
    return count;
  }
}
