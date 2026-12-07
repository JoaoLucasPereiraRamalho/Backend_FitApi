import { generateKeyPairSync } from 'node:crypto';
import type {
  DataExport,
  LoginSession,
  TrainerProfile,
  User,
  UserTokenPurpose,
} from '../../../generated/prisma/client.js';
import type { Clock, IdGenerator } from '../../../platform/clock-and-ids/index.js';
import { loadConfig, type AppConfig } from '../../../platform/config/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { Mailer, MailMessage } from '../../../platform/mail/index.js';
import { AccessTokens } from '../access-tokens.js';
import { AccountService } from '../account.service.js';
import { AuthService } from '../auth.service.js';
import type { NewConsent } from '../consents.repository.js';
import { IdentityService } from '../identity.service.js';
import type { NewLoginSession, SessionRevokeReason } from '../login-sessions.repository.js';
import { PasswordHasher } from '../password-hasher.js';
import type { StoredRefreshToken } from '../refresh-tokens.repository.js';
import { SessionsService } from '../sessions.service.js';
import {
  MissingSystemSettingError,
  type LegalTextSetting,
  type PositiveIntSetting,
} from '../system-settings.repository.js';
import type { TokenIssuer } from '../token-issuer.js';
import type { NewUserToken } from '../user-tokens.repository.js';
import type { NewUser, TrainerCard } from '../users.repository.js';

// O gancho da gamificação abre um savepoint com SQL cru; aqui ele não tem efeito.
const tx = { $executeRawUnsafe: () => Promise.resolve(0) } as unknown as TransactionContext;

export interface StoredToken extends NewUserToken {
  usedAt: Date | null;
}

export interface StoredRefresh {
  id: string;
  sessionId: string;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
}

/** Sessão aberta pronta para o teste montar o cenário. */
export function openSession(
  id: string,
  userId: string,
  now = new Date('2026-11-20T12:00:00Z'),
): LoginSession {
  return {
    id,
    userId,
    client: 'MOBILE',
    userAgent: null,
    createdAt: now,
    lastUsedAt: now,
    expiresAt: new Date(now.getTime() + 30 * 86_400_000),
    revokedAt: null,
    revokeReason: null,
  };
}

interface Tables {
  users: User[];
  studentProfiles: {
    userId: string;
    birthDate: Date | null;
    heightCm?: number | null;
    goal?: string | null;
    level?: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | null;
  }[];
  trainerProfiles: TrainerProfile[];
  consentRows: NewConsent[];
  tokens: StoredToken[];
  sessions: LoginSession[];
  refreshRows: StoredRefresh[];
}

/**
 * Tabelas de identity em memória com o mesmo contrato dos repositórios. A unidade de trabalho
 * desfaz as gravações quando o trabalho falha, como a transação do banco.
 */
export class InMemoryIdentity implements Tables {
  users: User[] = [];
  studentProfiles: {
    userId: string;
    birthDate: Date | null;
    heightCm?: number | null;
    goal?: string | null;
    level?: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | null;
  }[] = [];
  trainerProfiles: TrainerProfile[] = [];
  consentRows: (NewConsent & { revokedAt?: Date | null })[] = [];

  /** Mais recentes primeiro, como o repositório. */
  private consentsOf(userId: string) {
    return this.consentRows
      .map((row, index) => ({ ...row, revokedAt: row.revokedAt ?? null, index }))
      .filter((row) => row.userId === userId)
      .sort((a, b) => b.grantedAt.getTime() - a.grantedAt.getTime() || b.index - a.index)
      .map(({ index: _index, ...row }) => row);
  }
  dataExports: DataExport[] = [];
  tokens: StoredToken[] = [];
  sessions: LoginSession[] = [];
  refreshRows: StoredRefresh[] = [];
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
    studentInactiveAfterDays: 7,
    studentActiveMaxDays: 3,
    highRpeAlertDays: 7,
    sessionAutoCloseInactivityHours: 4,
    oneRmMinExecutions: 3,
    oneRmWindowDays: 28,
    oneRmMaxReps: 10,
    lateSyncWindowDays: 7,
    streakAtRiskHour: 18,
    quietHoursStartHour: 22,
    quietHoursEndHour: 8,
    endedLinksVisibleDays: 90,
    minAppVersion: '1.0.0',
    minAppVersionAndroid: '1.0.0',
    minAppVersionIos: '1.0.0',
    appUpdateUrlAndroid: '',
    appUpdateUrlIos: '',
    loginMaxFailedAttempts: 5,
    videoMaxDurationSeconds: 60,
    videoMaxBytes: 104857600,
    videoDailyLimit: 20,
    videoUploadExpiresHours: 24,
  };
  numberSettings: Partial<Record<PositiveIntSetting, number>> = {
    loginMaxFailedAttempts: 5,
    loginLockoutMinutes: 15,
    dataExportCooldownHours: 24,
    dataExportRetentionDays: 7,
    accountDeletionGraceDays: 7,
    retentionSessionsDays: 90,
    retentionUserTokensDays: 30,
  };

  readonly uow = {
    run: vi.fn(async <T>(work: (t: TransactionContext) => Promise<T>): Promise<T> => {
      const snapshot: Tables = structuredClone({
        users: this.users,
        studentProfiles: this.studentProfiles,
        trainerProfiles: this.trainerProfiles,
        consentRows: this.consentRows,
        tokens: this.tokens,
        sessions: this.sessions,
        refreshRows: this.refreshRows,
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
    findStudentCards: (_tx: TransactionContext, ids: string[]) =>
      Promise.resolve(
        this.users
          .filter((row) => ids.includes(row.id) && row.role === 'STUDENT' && !row.deletedAt)
          .map((row) => {
            const profile = this.studentProfiles.find((item) => item.userId === row.id);
            const sessions = this.sessions
              .filter((session) => session.userId === row.id)
              .sort((a, b) => b.lastUsedAt.getTime() - a.lastUsedAt.getTime());
            return {
              id: row.id,
              name: row.name,
              timezone: row.timezone,
              birthDate: profile?.birthDate?.toISOString().slice(0, 10) ?? null,
              heightCm: profile?.heightCm ?? null,
              goal: profile?.goal ?? null,
              level: profile?.level ?? null,
              lastAccessAt: sessions[0]?.lastUsedAt ?? null,
            };
          }),
      ),
    findSummaries: (_tx: TransactionContext, ids: string[]) =>
      Promise.resolve(
        this.users
          .filter((row) => ids.includes(row.id))
          .map(({ id, name, role, deletedAt }) => ({ id, name, role, deletedAt })),
      ),
    findWithProfiles: (_tx: TransactionContext, id: string) => {
      const user = this.users.find((row) => row.id === id && !row.deletedAt);
      if (!user) return Promise.resolve(null);
      const student = this.studentProfiles.find((row) => row.userId === id);
      return Promise.resolve({
        ...user,
        studentProfile: student
          ? {
              userId: id,
              birthDate: student.birthDate,
              heightCm: student.heightCm ?? null,
              goal: student.goal ?? null,
              level: student.level ?? null,
            }
          : null,
        trainerProfile: this.trainerProfiles.find((row) => row.userId === id) ?? null,
      });
    },
    updateProfile: (
      _tx: TransactionContext,
      id: string,
      changes: { name?: string; timezone?: string; loadUnit?: 'KG' | 'LBS' },
      now: Date,
    ): Promise<void> => {
      Object.assign(this.userById(id), changes, { updatedAt: now });
      return Promise.resolve();
    },
    findTrainerCard: (_tx: TransactionContext, id: string): Promise<TrainerCard | null> => {
      const user = this.users.find(
        (row) => row.id === id && row.role === 'TRAINER' && !row.deletedAt,
      );
      const profile = this.trainerProfiles.find((row) => row.userId === id);
      return Promise.resolve(
        user && profile
          ? {
              id: user.id,
              name: user.name,
              timezone: user.timezone,
              cref: profile.cref,
              specialties: profile.specialties,
            }
          : null,
      );
    },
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
        deletionRequestedAt: null,
        deletionScheduledFor: null,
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
    scheduleDeletion: (
      _tx: TransactionContext,
      input: { id: string; requestedAt: Date; scheduledFor: Date },
    ): Promise<void> => {
      const row = this.userById(input.id);
      row.deletionRequestedAt = input.requestedAt;
      row.deletionScheduledFor = input.scheduledFor;
      return Promise.resolve();
    },
    cancelDeletion: (_tx: TransactionContext, id: string, now: Date): Promise<boolean> => {
      const row = this.userById(id);
      if (row.deletedAt || !row.deletionScheduledFor || row.deletionScheduledFor <= now) {
        return Promise.resolve(false);
      }
      row.deletionRequestedAt = null;
      row.deletionScheduledFor = null;
      return Promise.resolve(true);
    },
    findDueForDeletion: (_tx: TransactionContext, now: Date, limit: number) =>
      Promise.resolve(
        this.users
          .filter(
            (row) => !row.deletedAt && row.deletionScheduledFor && row.deletionScheduledFor <= now,
          )
          .slice(0, limit)
          .map(({ id, name, email, role }) => ({ id, name, email, role })),
      ),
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

  readonly studentProfilesRepository = {
    create: (
      _tx: TransactionContext,
      profile: { userId: string; birthDate: Date | null },
    ): Promise<void> => {
      this.studentProfiles.push(profile);
      return Promise.resolve();
    },
  };

  readonly consentsRepository = {
    createMany: (_tx: TransactionContext, consents: NewConsent[]): Promise<void> => {
      this.consentRows.push(...consents);
      return Promise.resolve();
    },
    findActive: (_tx: TransactionContext, userId: string, type: NewConsent['type']) => {
      const row = this.consentsOf(userId).find(
        (consent) => consent.type === type && consent.revokedAt === null,
      );
      return Promise.resolve(row ?? null);
    },
    listByUser: (_tx: TransactionContext, userId: string) =>
      Promise.resolve(this.consentsOf(userId)),
    revokeActive: (
      _tx: TransactionContext,
      input: { userId: string; type: NewConsent['type']; now: Date },
    ): Promise<number> => {
      let count = 0;
      for (const row of this.consentRows) {
        if (row.userId === input.userId && row.type === input.type && !row.revokedAt) {
          row.revokedAt = input.now;
          count += 1;
        }
      }
      return Promise.resolve(count);
    },
  };

  readonly dataExportsRepository = {
    create: (
      _tx: TransactionContext,
      input: { id: string; userId: string; requestedAt: Date },
    ): Promise<void> => {
      this.dataExports.push({
        ...input,
        status: 'PENDING',
        completedAt: null,
        fileKey: null,
        sizeBytes: null,
        expiresAt: null,
      });
      return Promise.resolve();
    },
    findById: (_tx: TransactionContext, id: string) =>
      Promise.resolve(this.dataExports.find((row) => row.id === id) ?? null),
    latestOf: (_tx: TransactionContext, userId: string) =>
      Promise.resolve(
        [...this.dataExports]
          .filter((row) => row.userId === userId)
          .sort((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime())[0] ?? null,
      ),
    markReady: (
      _tx: TransactionContext,
      input: { id: string; fileKey: string; sizeBytes: number; completedAt: Date; expiresAt: Date },
    ): Promise<void> => {
      const row = this.dataExports.find((item) => item.id === input.id);
      if (row) Object.assign(row, { ...input, status: 'READY' });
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
    getPositiveInt: (_tx: TransactionContext, key: PositiveIntSetting): Promise<number> => {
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
    create: (_tx: TransactionContext, session: NewLoginSession): Promise<void> => {
      this.sessions.push({
        id: session.id,
        userId: session.userId,
        client: session.client,
        userAgent: session.userAgent,
        createdAt: session.now,
        lastUsedAt: session.now,
        expiresAt: session.expiresAt,
        revokedAt: null,
        revokeReason: null,
      });
      return Promise.resolve();
    },
    findActive: (_tx: TransactionContext, id: string, now: Date): Promise<LoginSession | null> =>
      Promise.resolve(
        this.sessions.find((row) => row.id === id && !row.revokedAt && row.expiresAt > now) ?? null,
      ),
    listActive: (_tx: TransactionContext, userId: string, now: Date): Promise<LoginSession[]> =>
      Promise.resolve(
        this.sessions
          .filter((row) => row.userId === userId && !row.revokedAt && row.expiresAt > now)
          .sort((a, b) => b.lastUsedAt.getTime() - a.lastUsedAt.getTime()),
      ),
    touch: (_tx: TransactionContext, id: string, now: Date, expiresAt: Date): Promise<void> => {
      const row = this.sessions.find((session) => session.id === id);
      if (row) Object.assign(row, { lastUsedAt: now, expiresAt });
      return Promise.resolve();
    },
    revoke: (
      _tx: TransactionContext,
      { id, userId }: { id: string; userId: string },
      reason: SessionRevokeReason,
      now: Date,
    ): Promise<boolean> => {
      const row = this.sessions.find(
        (session) => session.id === id && session.userId === userId && !session.revokedAt,
      );
      if (!row) return Promise.resolve(false);
      Object.assign(row, { revokedAt: now, revokeReason: reason });
      return Promise.resolve(true);
    },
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

  readonly refreshTokensRepository = {
    create: (
      _tx: TransactionContext,
      token: { id: string; sessionId: string; tokenHash: string; now: Date; expiresAt: Date },
    ): Promise<void> => {
      this.refreshRows.push({
        id: token.id,
        sessionId: token.sessionId,
        tokenHash: token.tokenHash,
        createdAt: token.now,
        expiresAt: token.expiresAt,
        usedAt: null,
      });
      return Promise.resolve();
    },
    findByHash: (
      _tx: TransactionContext,
      tokenHash: string,
    ): Promise<StoredRefreshToken | null> => {
      const row = this.refreshRows.find((token) => token.tokenHash === tokenHash);
      const session = row && this.sessions.find((s) => s.id === row.sessionId);
      return Promise.resolve(
        row && session
          ? {
              id: row.id,
              sessionId: row.sessionId,
              userId: session.userId,
              expiresAt: row.expiresAt,
              usedAt: row.usedAt,
            }
          : null,
      );
    },
    consume: (_tx: TransactionContext, id: string, now: Date): Promise<boolean> => {
      const row = this.refreshRows.find((token) => token.id === id && !token.usedAt);
      if (!row) return Promise.resolve(false);
      row.usedAt = now;
      return Promise.resolve(true);
    },
  };

  private userById(id: string): User {
    const row = this.users.find((user) => user.id === id);
    if (!row) throw new Error(`usuário ${id} não existe`);
    return row;
  }
}

export const TEST_WEB_APP_URL = 'http://painel.teste';

/** Configuração dos testes de unidade, com chave de assinatura descartável. */
export const TEST_CONFIG: AppConfig = loadConfig({
  DATABASE_URL: 'postgresql://localhost/fittrack_test',
  STORAGE_BUCKET: 'fittrack-teste',
  STORAGE_ACCESS_KEY_ID: 'teste',
  STORAGE_SECRET_ACCESS_KEY: 'teste-segredo',
  FIELD_ENCRYPTION_KEYS: 'k1:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
  FIELD_ENCRYPTION_ACTIVE_KEY: 'k1',
  WEB_APP_URL: TEST_WEB_APP_URL,
  JWT_PRIVATE_KEY: generateKeyPairSync('ed25519')
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString(),
});

/** Contexto de login do app (refresh no corpo, sessão de 30 dias). */
export const MOBILE_CONTEXT = { client: 'MOBILE', userAgent: 'okhttp/4.12' } as const;
export const WEB_CONTEXT = { client: 'WEB', userAgent: 'Mozilla/5.0' } as const;

/** Os services de identity sobre as tabelas em memória, com JWT de verdade. */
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
  const account = new AccountService(
    uow,
    db.usersRepository,
    db.userTokensRepository,
    db.loginSessionsRepository,
    hasher,
    db.mailer,
    TEST_CONFIG,
    clock,
    ids,
  );
  const identity = new IdentityService(
    uow,
    db.usersRepository,
    db.trainerProfilesRepository,
    db.studentProfilesRepository,
    db.consentsRepository,
    db.settingsRepository,
    hasher,
    account,
    clock,
    ids,
  );
  const accessTokens = new AccessTokens(TEST_CONFIG, clock, ids);
  const sessions = new SessionsService(
    uow,
    db.loginSessionsRepository,
    db.refreshTokensRepository,
    db.usersRepository,
    accessTokens,
    clock,
    ids,
  );
  const auth = new AuthService(
    uow,
    db.usersRepository,
    db.settingsRepository,
    hasher,
    clock,
    tokens ?? sessions,
  );
  return { identity, auth, account, sessions, accessTokens, hasher };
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
