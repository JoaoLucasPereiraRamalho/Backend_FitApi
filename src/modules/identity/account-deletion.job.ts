import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { MAILER, type Mailer } from '../../platform/mail/index.js';
import type { RecurringJob } from '../../platform/queue/index.js';
import { accountDeletedMessage } from './account-emails.js';
import { IdentityPersonalData } from './identity-personal-data.js';
import { PERSONAL_DATA_SOURCES, type PersonalDataSource } from './personal-data.js';
import { UsersRepository } from './users.repository.js';

const BATCH = 20;

/**
 * De hora em hora, apaga as contas com o prazo de arrependimento vencido: cada módulo apaga ou
 * anonimiza a sua parte e, por último, identity anonimiza a conta. Uma conta que falhar no meio
 * continua na fila e é tentada de novo na próxima rodada (cada etapa pode repetir).
 */
@Injectable()
export class AccountDeletionJob implements RecurringJob {
  readonly name = 'account-deletion';
  readonly cron = '30 * * * *';
  private readonly logger = new Logger(AccountDeletionJob.name);

  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UsersRepository,
    private readonly account: IdentityPersonalData,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(CLOCK) private readonly clock: Clock,
    @Optional()
    @Inject(PERSONAL_DATA_SOURCES)
    private readonly sources: PersonalDataSource[] = [],
  ) {}

  async run(): Promise<number> {
    const now = this.clock.now();
    const due = await this.uow.run((tx) => this.users.findDueForDeletion(tx, now, BATCH));
    let deleted = 0;
    for (const user of due) {
      try {
        for (const source of this.sources) await source.erase(user, now);
        // Antes de anonimizar, enquanto ainda há para onde mandar.
        await this.mailer.send(accountDeletedMessage(user)).catch(() => undefined);
        await this.account.erase(user, now);
        deleted += 1;
      } catch (error) {
        this.logger.error({ msg: 'exclusão de conta falhou', userId: user.id, err: error });
      }
    }
    return deleted;
  }
}
