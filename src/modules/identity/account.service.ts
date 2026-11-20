import { Inject, Injectable, Logger } from '@nestjs/common';
import type { User } from '../../generated/prisma/client.js';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import { UnitOfWork, type TransactionContext } from '../../platform/database/index.js';
import { MAILER, type Mailer, type MailMessage } from '../../platform/mail/index.js';
import { ValidationError } from '../../shared-kernel/errors/index.js';
import {
  EMAIL_VERIFICATION_TTL_HOURS,
  PASSWORD_RESET_TTL_MINUTES,
  emailVerificationMessage,
  passwordResetMessage,
} from './account-emails.js';
import { normalizeEmail } from './email.js';
import { generateEmailToken, hashEmailToken } from './email-tokens.js';
import { LinkTokenInvalidError } from './identity.errors.js';
import { LoginSessionsRepository } from './login-sessions.repository.js';
import { PasswordHasher } from './password-hasher.js';
import { checkPassword } from './password-policy.js';
import { UserTokensRepository } from './user-tokens.repository.js';
import { UsersRepository } from './users.repository.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Verificação de e-mail e redefinição de senha por link de uso único. */
@Injectable()
export class AccountService {
  private readonly logger = new Logger(AccountService.name);

  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UsersRepository,
    private readonly tokens: UserTokensRepository,
    private readonly sessions: LoginSessionsRepository,
    private readonly hasher: PasswordHasher,
    @Inject(MAILER) private readonly mailer: Mailer,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  /**
   * Gera o link de verificação dentro da transação de quem chama (ex.: o cadastro), anulando
   * os anteriores. O envio fica com `deliver`, depois do commit.
   */
  async createEmailVerification(
    tx: TransactionContext,
    user: Pick<User, 'id' | 'name' | 'email'>,
  ): Promise<MailMessage> {
    const now = this.clock.now();
    await this.tokens.invalidateActive(tx, user.id, 'EMAIL_VERIFICATION', now);
    const { token, tokenHash } = generateEmailToken();
    await this.tokens.create(tx, {
      id: this.ids.next(),
      userId: user.id,
      purpose: 'EMAIL_VERIFICATION',
      tokenHash,
      createdAt: now,
      expiresAt: new Date(now.getTime() + EMAIL_VERIFICATION_TTL_HOURS * HOUR_MS),
    });
    return emailVerificationMessage(user, this.config.webAppUrl, token);
  }

  /**
   * Envia depois do commit. Falha de envio não desfaz o que já foi gravado: fica no log e o
   * usuário pede outro link (resend-verification ou forgot-password).
   */
  async deliver(message: MailMessage): Promise<boolean> {
    try {
      await this.mailer.send(message);
      return true;
    } catch (error) {
      this.logger.error({ msg: 'falha ao enviar e-mail', template: message.template, err: error });
      return false;
    }
  }

  async verifyEmail(token: string): Promise<void> {
    const now = this.clock.now();
    await this.uow.run(async (tx) => {
      const userId = await this.tokens.consume(
        tx,
        hashEmailToken(token),
        'EMAIL_VERIFICATION',
        now,
      );
      if (!userId) throw new LinkTokenInvalidError();
      await this.users.markEmailVerified(tx, userId, now);
    });
  }

  /** Responde igual exista ou não a conta; só envia para conta ativa ainda não verificada. */
  async resendEmailVerification(email: string): Promise<void> {
    const message = await this.uow.run(async (tx) => {
      const user = await this.users.findByEmail(tx, normalizeEmail(email));
      if (!user || user.deletedAt || user.emailVerifiedAt) return null;
      return this.createEmailVerification(tx, user);
    });
    if (message) await this.deliver(message);
  }

  /** Responde igual exista ou não a conta (forgot-password sempre 204). */
  async requestPasswordReset(email: string): Promise<void> {
    const now = this.clock.now();
    const message = await this.uow.run(async (tx) => {
      const user = await this.users.findByEmail(tx, normalizeEmail(email));
      if (!user || user.deletedAt) return null;
      await this.tokens.invalidateActive(tx, user.id, 'PASSWORD_RESET', now);
      const { token, tokenHash } = generateEmailToken();
      await this.tokens.create(tx, {
        id: this.ids.next(),
        userId: user.id,
        purpose: 'PASSWORD_RESET',
        tokenHash,
        createdAt: now,
        expiresAt: new Date(now.getTime() + PASSWORD_RESET_TTL_MINUTES * MINUTE_MS),
      });
      return passwordResetMessage(user, this.config.webAppUrl, token);
    });
    if (message) await this.deliver(message);
  }

  /**
   * Troca a senha pelo link e encerra todas as sessões. A política de senha é conferida antes
   * de consumir o token, para que uma senha fraca não queime o link.
   */
  async resetPassword(token: string, password: string): Promise<void> {
    const violations = checkPassword(password);
    if (violations.length > 0) {
      throw new ValidationError(
        violations.map(({ rule, message }) => ({ field: 'password', rule, message })),
      );
    }
    const passwordHash = await this.hasher.hash(password);
    const now = this.clock.now();

    await this.uow.run(async (tx) => {
      const userId = await this.tokens.consume(tx, hashEmailToken(token), 'PASSWORD_RESET', now);
      if (!userId) throw new LinkTokenInvalidError();
      await this.users.resetPassword(tx, userId, passwordHash, now);
      // Quem abriu o link provou que controla o e-mail.
      await this.users.markEmailVerified(tx, userId, now);
      await this.tokens.invalidateActive(tx, userId, 'PASSWORD_RESET', now);
      await this.sessions.revokeAll(tx, userId, 'PASSWORD_RESET', now);
    });
  }
}
