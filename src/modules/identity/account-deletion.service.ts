import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { MAILER, type Mailer } from '../../platform/mail/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError, ValidationError } from '../../shared-kernel/errors/index.js';
import { accountDeletionScheduledMessage } from './account-emails.js';
import { DevicesRepository } from './devices.repository.js';
import { LoginSessionsRepository } from './login-sessions.repository.js';
import { PasswordHasher } from './password-hasher.js';
import type { DeleteAccountInput } from './schemas/account-deletion.schema.js';
import { SystemSettingsRepository } from './system-settings.repository.js';
import { UsersRepository } from './users.repository.js';

const DAY_MS = 86_400_000;

export interface AccountDeletionView {
  requestedAt: string;
  scheduledFor: string;
}

/**
 * Exclusão da conta pelo titular (DELETE /me). O pedido encerra sessões e aparelhos na hora e
 * agenda a anonimização para depois do prazo de arrependimento; quem entrar de novo dentro do
 * prazo pode cancelar. Quem apaga é o AccountDeletionJob, no worker.
 */
@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UsersRepository,
    private readonly sessions: LoginSessionsRepository,
    private readonly devices: DevicesRepository,
    private readonly settings: SystemSettingsRepository,
    private readonly hasher: PasswordHasher,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async schedule(user: AuthenticatedUser, input: DeleteAccountInput): Promise<AccountDeletionView> {
    const account = await this.uow.run((tx) => this.users.findById(tx, user.id));
    if (!account || account.deletedAt) throw new NotFoundError();
    if (
      !account.passwordHash ||
      !(await this.hasher.verify(input.password, account.passwordHash))
    ) {
      throw new ValidationError([
        { field: 'password', rule: 'password', message: 'Senha incorreta.' },
      ]);
    }
    const now = this.clock.now();
    const scheduledFor = await this.uow.run(async (tx) => {
      const graceDays = await this.settings.getPositiveInt(tx, 'accountDeletionGraceDays');
      // Pedir de novo não adia: vale o primeiro prazo.
      const until = account.deletionScheduledFor ?? new Date(now.getTime() + graceDays * DAY_MS);
      await this.users.scheduleDeletion(tx, {
        id: user.id,
        requestedAt: account.deletionRequestedAt ?? now,
        scheduledFor: until,
      });
      await this.sessions.revokeAll(tx, user.id, 'ACCOUNT_DELETED', now);
      await this.devices.deleteAllOf(tx, user.id);
      return until;
    });
    // O pedido já está gravado e as sessões encerradas: o aviso por e-mail não pode desfazer isso.
    await this.mailer
      .send(accountDeletionScheduledMessage(account, scheduledFor))
      .catch((error: unknown) =>
        this.logger.warn({ msg: 'aviso de exclusão não enviado', userId: user.id, err: error }),
      );
    return {
      requestedAt: (account.deletionRequestedAt ?? now).toISOString(),
      scheduledFor: scheduledFor.toISOString(),
    };
  }

  async status(user: AuthenticatedUser): Promise<AccountDeletionView | null> {
    const account = await this.uow.run((tx) => this.users.findById(tx, user.id));
    if (!account?.deletionScheduledFor || !account.deletionRequestedAt) return null;
    return {
      requestedAt: account.deletionRequestedAt.toISOString(),
      scheduledFor: account.deletionScheduledFor.toISOString(),
    };
  }

  /** Cancelar sem pedido em aberto não é erro: o resultado é o mesmo (conta mantida). */
  async cancel(user: AuthenticatedUser): Promise<void> {
    await this.uow.run((tx) => this.users.cancelDeletion(tx, user.id, this.clock.now()));
  }
}
