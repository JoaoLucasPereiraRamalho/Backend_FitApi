import type { TrainerProfile, User } from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { NewConsent } from '../consents.repository.js';
import { MissingSystemSettingError, type LegalTextSetting } from '../system-settings.repository.js';
import type { NewUser } from '../users.repository.js';

const tx = {} as TransactionContext;

/**
 * Tabelas de identity em memória com o mesmo contrato dos repositórios. A unidade de trabalho
 * desfaz as gravações quando o trabalho falha, como a transação do banco.
 */
export class InMemoryIdentity {
  users: User[] = [];
  trainerProfiles: TrainerProfile[] = [];
  consentRows: NewConsent[] = [];
  settingValues: Partial<Record<LegalTextSetting, string>> = {
    termsOfUseVersion: '2026-11-01',
    privacyPolicyVersion: '2026-11-01',
  };

  readonly uow = {
    run: vi.fn(async <T>(work: (t: TransactionContext) => Promise<T>): Promise<T> => {
      const snapshot = {
        users: [...this.users],
        trainerProfiles: [...this.trainerProfiles],
        consentRows: [...this.consentRows],
      };
      try {
        return await work(tx);
      } catch (error) {
        Object.assign(this, snapshot);
        throw error;
      }
    }),
  };

  readonly usersRepository = {
    findByEmail: (_tx: TransactionContext, email: string): Promise<User | null> =>
      Promise.resolve(this.users.find((row) => row.email === email) ?? null),
    create: (_tx: TransactionContext, user: NewUser): Promise<User> => {
      const row: User = {
        id: user.id,
        name: user.name,
        email: user.email,
        passwordHash: user.passwordHash,
        role: user.role,
        timezone: user.timezone,
        loadUnit: user.loadUnit,
        emailVerifiedAt: null,
        createdAt: user.now,
        updatedAt: user.now,
        deletedAt: null,
        failedLoginCount: 0,
        lockedUntil: null,
      };
      this.users.push(row);
      return Promise.resolve(row);
    },
  };

  readonly trainerProfilesRepository = {
    create: (
      _tx: TransactionContext,
      profile: { userId: string; cref: string; specialties: string[] },
    ): Promise<TrainerProfile> => {
      const row: TrainerProfile = { ...profile, plan: 'PRO' };
      this.trainerProfiles.push(row);
      return Promise.resolve(row);
    },
  };

  readonly consentsRepository = {
    createMany: (_tx: TransactionContext, consents: NewConsent[]): Promise<void> => {
      this.consentRows.push(...consents);
      return Promise.resolve();
    },
  };

  readonly settingsRepository = {
    getString: (_tx: TransactionContext, key: LegalTextSetting): Promise<string> => {
      const value = this.settingValues[key];
      return value ? Promise.resolve(value) : Promise.reject(new MissingSystemSettingError(key));
    },
  };
}
