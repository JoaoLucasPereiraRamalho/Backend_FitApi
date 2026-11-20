import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { LoadUnit, Role, User } from '../../generated/prisma/client.js';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { normalizeEmail } from './email.js';
import { AccountLockedError, InvalidCredentialsError } from './identity.errors.js';
import { PasswordHasher } from './password-hasher.js';
import { SystemSettingsRepository } from './system-settings.repository.js';
import {
  TOKEN_ISSUER,
  type IssuedTokens,
  type SessionContext,
  type TokenIssuer,
} from './token-issuer.js';
import { UsersRepository } from './users.repository.js';

export interface LoggedUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  timezone: string;
  loadUnit: LoadUnit;
  emailVerified: boolean;
}

export interface LoginResult extends IssuedTokens {
  user: LoggedUser;
}

const MINUTE_MS = 60_000;

const toLoggedUser = (user: User): LoggedUser => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  timezone: user.timezone,
  loadUnit: user.loadUnit,
  emailVerified: user.emailVerifiedAt !== null,
});

@Injectable()
export class AuthService {
  // Hash de uma senha aleatória, para que e-mail inexistente custe o mesmo tempo que senha errada.
  private decoyHash: Promise<string> | undefined;

  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UsersRepository,
    private readonly settings: SystemSettingsRepository,
    private readonly hasher: PasswordHasher,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(TOKEN_ISSUER) private readonly tokens: TokenIssuer,
  ) {}

  /**
   * Login com e-mail e senha. Conta bloqueada responde 423 antes de conferir a senha, para que
   * tentar senhas durante o bloqueio não adiante. A falha que atinge o limite já bloqueia.
   */
  async login(email: string, password: string, context: SessionContext): Promise<LoginResult> {
    const now = this.clock.now();
    const user = await this.uow.run((tx) => this.users.findByEmail(tx, normalizeEmail(email)));

    if (!user?.passwordHash || user.deletedAt) {
      await this.hasher.verify(password, await this.decoy());
      throw new InvalidCredentialsError();
    }
    if (user.lockedUntil && user.lockedUntil > now) {
      throw new AccountLockedError(secondsUntil(user.lockedUntil, now));
    }

    const passwordHash = user.passwordHash;
    if (!(await this.hasher.verify(password, passwordHash))) {
      const lockedUntil = await this.uow.run(async (tx) => {
        const maxAttempts = await this.settings.getPositiveInt(tx, 'loginMaxFailedAttempts');
        const minutes = await this.settings.getPositiveInt(tx, 'loginLockoutMinutes');
        const until = new Date(now.getTime() + minutes * MINUTE_MS);
        const { locked } = await this.users.registerFailedLogin(tx, user.id, {
          maxAttempts,
          lockedUntil: until,
          now,
        });
        return locked ? until : null;
      });
      if (lockedUntil) throw new AccountLockedError(secondsUntil(lockedUntil, now));
      throw new InvalidCredentialsError();
    }

    const rehash = this.hasher.needsRehash(passwordHash) ? await this.hasher.hash(password) : null;
    if (user.failedLoginCount > 0 || user.lockedUntil || rehash) {
      await this.uow.run(async (tx) => {
        if (user.failedLoginCount > 0 || user.lockedUntil) {
          await this.users.clearLoginFailures(tx, user.id, now);
        }
        if (rehash) await this.users.updatePasswordHash(tx, user.id, rehash, now);
      });
    }

    const issued = await this.tokens.issue({ id: user.id, role: user.role }, context);
    return { ...issued, user: toLoggedUser(user) };
  }

  private decoy(): Promise<string> {
    this.decoyHash ??= this.hasher.hash(randomBytes(32).toString('base64'));
    return this.decoyHash;
  }
}

function secondsUntil(until: Date, now: Date): number {
  return Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 1000));
}
