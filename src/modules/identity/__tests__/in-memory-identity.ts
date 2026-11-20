import type { TrainerProfile, User } from '../../../generated/prisma/client.js';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { NewConsent } from '../consents.repository.js';
import {
  MissingSystemSettingError,
  type LegalTextSetting,
  type LoginLockoutSetting,
} from '../system-settings.repository.js';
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
  numberSettings: Partial<Record<LoginLockoutSetting, number>> = {
    loginMaxFailedAttempts: 5,
    loginLockoutMinutes: 15,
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
    registerFailedLogin: (
      _tx: TransactionContext,
      userId: string,
      options: { maxAttempts: number; lockedUntil: Date; now: Date },
    ): Promise<{ locked: boolean }> => {
      const row = this.userById(userId);
      row.failedLoginCount += 1;
      if (row.failedLoginCount < options.maxAttempts) return Promise.resolve({ locked: false });
      row.failedLoginCount = 0;
      row.lockedUntil = options.lockedUntil;
      return Promise.resolve({ locked: true });
    },
    clearLoginFailures: (_tx: TransactionContext, userId: string): Promise<void> => {
      const row = this.userById(userId);
      row.failedLoginCount = 0;
      row.lockedUntil = null;
      return Promise.resolve();
    },
    updatePasswordHash: (
      _tx: TransactionContext,
      userId: string,
      passwordHash: string,
    ): Promise<void> => {
      this.userById(userId).passwordHash = passwordHash;
      return Promise.resolve();
    },
  };

  private userById(id: string): User {
    const row = this.users.find((user) => user.id === id);
    if (!row) throw new Error(`usuário ${id} não existe`);
    return row;
  }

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
    getPositiveInt: (_tx: TransactionContext, key: LoginLockoutSetting): Promise<number> => {
      const value = this.numberSettings[key];
      return value ? Promise.resolve(value) : Promise.reject(new MissingSystemSettingError(key));
    },
  };
}
