import type { TrainerProfile, User, UserTokenPurpose } from '../../../generated/prisma/client.js';
import type { Clock, IdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { AppConfig } from '../../../platform/config/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { Mailer, MailMessage } from '../../../platform/mail/index.js';
import { AccountService } from '../account.service.js';
import { AuthService } from '../auth.service.js';
import type { NewConsent } from '../consents.repository.js';
import { IdentityService } from '../identity.service.js';
import type { SessionRevokeReason } from '../login-sessions.repository.js';
import { PasswordHasher } from '../password-hasher.js';
import {
  MissingSystemSettingError,
  type LegalTextSetting,
  type LoginLockoutSetting,
} from '../system-settings.repository.js';
import type { TokenIssuer } from '../token-issuer.js';
import type { NewUserToken } from '../user-tokens.repository.js';
import type { NewUser } from '../users.repository.js';

const tx = {} as TransactionContext;

export interface StoredToken extends NewUserToken {
  usedAt: Date | null;
}

export interface StoredSession {
  id: string;
  userId: string;
  revokedAt: Date | null;
  revokeReason: string | null;
}

interface Tables {
  users: User[];
  trainerProfiles: TrainerProfile[];
  consentRows: NewConsent[];
  tokens: StoredToken[];
  sessions: StoredSession[];
}

/**
 * Tabelas de identity em memória com o mesmo contrato dos repositórios. A unidade de trabalho
 * desfaz as gravações quando o trabalho falha, como a transação do banco.
 */
export class InMemoryIdentity implements Tables {
  users: User[] = [];
  trainerProfiles: TrainerProfile[] = [];
  consentRows: NewConsent[] = [];
  tokens: StoredToken[] = [];
  sessions: StoredSession[] = [];
  readonly sentMail: MailMessage[] = [];
  settingValues: Partial<Record<LegalTextSetting, string>> = {
    termsOfUseVersion: '2026-11-01',
    privacyPolicyVersion: '2026-11-01',
  };
  /** Valores crus de system_settings lidos por GET /config. */
  publicSettings: Record<string, unknown> = {
    weeklyGoalDays: 5,
    validDayMinCompletedSetsPercent: 50,
    validDayMinDurationMinutes: 15,
    sessionEditWindowHours: 24,
    inviteExpiresInDays: 7,
    minAppVersion: '1.0.0',
    loginMaxFailedAttempts: 5,
  };
  numberSettings: Partial<Record<LoginLockoutSetting, number>> = {
    loginMaxFailedAttempts: 5,
    loginLockoutMinutes: 15,
  };

  readonly uow = {
    run: vi.fn(async <T>(work: (t: TransactionContext) => Promise<T>): Promise<T> => {
      const snapshot: Tables = structuredClone({
        users: this.users,
        trainerProfiles: this.trainerProfiles,
        consentRows: this.consentRows,
        tokens: this.tokens,
        sessions: this.sessions,
      });
      try {
        return await work(tx);
      } catch (error) {
        Object.assign(this, snapshot);
        throw error;
      }
    }),
  };

  readonly mailer: Mailer = {
    send: vi.fn((message: MailMessage) => {
      this.sentMail.push(message);
      return Promise.resolve();
    }),
  };

  readonly usersRepository = {
    findByEmail: (_tx: TransactionContext, email: string): Promise<User | null> =>
      Promise.resolve(this.users.find((row) => row.email === email) ?? null),
    findById: (_tx: TransactionContext, id: string): Promise<User | null> =>
      Promise.resolve(this.users.find((row) => row.id === id) ?? null),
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
    markEmailVerified: (_tx: TransactionContext, userId: string, now: Date): Promise<void> => {
      const row = this.userById(userId);
      row.emailVerifiedAt ??= now;
      return Promise.resolve();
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
    resetPassword: (
      _tx: TransactionContext,
      userId: string,
      passwordHash: string,
    ): Promise<void> => {
      const row = this.userById(userId);
      row.passwordHash = passwordHash;
      row.failedLoginCount = 0;
      row.lockedUntil = null;
      return Promise.resolve();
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
    getValues: (
      _tx: TransactionContext,
      keys: readonly string[],
    ): Promise<Record<string, unknown>> =>
      Promise.resolve(
        Object.fromEntries(
          keys
            .filter((key) => key in this.publicSettings)
            .map((key) => [key, this.publicSettings[key]]),
        ),
      ),
    getPositiveInt: (_tx: TransactionContext, key: LoginLockoutSetting): Promise<number> => {
      const value = this.numberSettings[key];
      return value ? Promise.resolve(value) : Promise.reject(new MissingSystemSettingError(key));
    },
  };

  readonly userTokensRepository = {
    create: (_tx: TransactionContext, token: NewUserToken): Promise<void> => {
      this.tokens.push({ ...token, usedAt: null });
      return Promise.resolve();
    },
    invalidateActive: (
      _tx: TransactionContext,
      userId: string,
      purpose: UserTokenPurpose,
      now: Date,
    ): Promise<void> => {
      for (const token of this.tokens) {
        if (token.userId === userId && token.purpose === purpose && !token.usedAt) {
          token.usedAt = now;
        }
      }
      return Promise.resolve();
    },
    consume: (
      _tx: TransactionContext,
      tokenHash: string,
      purpose: UserTokenPurpose,
      now: Date,
    ): Promise<string | null> => {
      const token = this.tokens.find((row) => row.tokenHash === tokenHash);
      if (!token || token.purpose !== purpose || token.usedAt || token.expiresAt <= now) {
        return Promise.resolve(null);
      }
      token.usedAt = now;
      return Promise.resolve(token.userId);
    },
  };

  readonly loginSessionsRepository = {
    revokeAll: (
      _tx: TransactionContext,
      userId: string,
      reason: SessionRevokeReason,
      now: Date,
    ): Promise<number> => {
      let count = 0;
      for (const session of this.sessions) {
        if (session.userId === userId && !session.revokedAt) {
          session.revokedAt = now;
          session.revokeReason = reason;
          count += 1;
        }
      }
      return Promise.resolve(count);
    },
  };

  private userById(id: string): User {
    const row = this.users.find((user) => user.id === id);
    if (!row) throw new Error(`usuário ${id} não existe`);
    return row;
  }
}

export const TEST_WEB_APP_URL = 'http://painel.teste';

/** Os três services de identity sobre as tabelas em memória. */
export function identityServices(
  db: InMemoryIdentity,
  {
    clock,
    ids,
    tokens,
    hasher = new PasswordHasher(),
  }: {
    clock: Clock;
    ids: IdGenerator;
    tokens?: TokenIssuer;
    hasher?: PasswordHasher;
  },
) {
  const uow = db.uow as unknown as UnitOfWork;
  const config = { webAppUrl: TEST_WEB_APP_URL } as AppConfig;
  const account = new AccountService(
    uow,
    db.usersRepository,
    db.userTokensRepository,
    db.loginSessionsRepository,
    hasher,
    db.mailer,
    config,
    clock,
    ids,
  );
  const identity = new IdentityService(
    uow,
    db.usersRepository,
    db.trainerProfilesRepository,
    db.consentsRepository,
    db.settingsRepository,
    hasher,
    account,
    clock,
    ids,
  );
  const issuer: TokenIssuer = tokens ?? {
    issue: () =>
      Promise.resolve({ accessToken: 'access', expiresIn: 900, refreshToken: 'refresh' }),
  };
  const auth = new AuthService(
    uow,
    db.usersRepository,
    db.settingsRepository,
    hasher,
    clock,
    issuer,
  );
  return { identity, auth, account, hasher };
}

/** Relógio que o teste avança, para simular vencimento e fim de bloqueio. */
export class SteppingClock implements Clock {
  private current: number;

  constructor(iso: string) {
    this.current = Date.parse(iso);
  }

  now(): Date {
    return new Date(this.current);
  }

  advanceMinutes(minutes: number): void {
    this.current += minutes * 60_000;
  }
}
