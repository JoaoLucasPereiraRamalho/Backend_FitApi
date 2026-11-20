import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ClientKind, Role } from '../../generated/prisma/client.js';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork, type TransactionContext } from '../../platform/database/index.js';
import { UnauthenticatedError, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import { AccessTokens } from './access-tokens.js';
import { RefreshReusedError } from './identity.errors.js';
import { LoginSessionsRepository } from './login-sessions.repository.js';
import { RefreshTokensRepository } from './refresh-tokens.repository.js';
import type { IssuedTokens, SessionContext, TokenIssuer } from './token-issuer.js';
import { UsersRepository } from './users.repository.js';

const HOUR_MS = 3_600_000;

/**
 * Prazo de inatividade da sessão: cada refresh renova. Web 12 h (RF-W01); no mobile o aluno
 * entra uma vez e continua logado enquanto usar o app pelo menos uma vez por mês.
 */
export const SESSION_IDLE_TTL_MS: Record<ClientKind, number> = {
  WEB: 12 * HOUR_MS,
  MOBILE: 30 * 24 * HOUR_MS,
};

const newRefreshToken = () => `rt_${randomBytes(32).toString('base64url')}`;
const hashRefreshToken = (token: string) => createHash('sha256').update(token).digest('hex');

export interface ActiveSession {
  id: string;
  client: ClientKind;
  userAgent: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  /** A sessão do access token que fez a consulta. */
  current: boolean;
}

type RefreshOutcome =
  | { kind: 'invalid' }
  | { kind: 'reused' }
  | { kind: 'rotated'; user: { id: string; role: Role }; sessionId: string; refreshToken: string };

/**
 * Sessões de login: cada uma é uma família de refresh tokens opacos, guardados só como hash.
 * Renovar troca o refresh usado por um novo; reusar um já trocado derruba a família inteira.
 */
@Injectable()
export class SessionsService implements TokenIssuer {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly sessions: LoginSessionsRepository,
    private readonly refreshTokens: RefreshTokensRepository,
    private readonly users: UsersRepository,
    private readonly accessTokens: AccessTokens,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  /** Abre a sessão do login e emite o primeiro par de tokens. */
  async issue(user: { id: string; role: Role }, context: SessionContext): Promise<IssuedTokens> {
    const now = this.clock.now();
    const sessionId = this.ids.next();
    const expiresAt = this.idleDeadline(context.client, now);
    const refreshToken = await this.uow.run(async (tx) => {
      await this.sessions.create(tx, {
        id: sessionId,
        userId: user.id,
        client: context.client,
        userAgent: context.userAgent,
        now,
        expiresAt,
      });
      return this.addRefreshToken(tx, sessionId, now, expiresAt);
    });
    return this.pair(user, sessionId, refreshToken);
  }

  /**
   * Troca o refresh por um par novo. Refresh já usado: revoga a sessão (família) e responde
   * REFRESH_REUSED. A revogação é gravada antes do erro sair, para não ser desfeita.
   */
  async refresh(refreshToken: string): Promise<IssuedTokens> {
    const now = this.clock.now();
    const outcome = await this.uow.run((tx) => this.rotate(tx, refreshToken, now));
    if (outcome.kind === 'reused') throw new RefreshReusedError();
    if (outcome.kind === 'invalid') throw new UnauthenticatedError();
    return this.pair(outcome.user, outcome.sessionId, outcome.refreshToken);
  }

  async logout(user: AuthenticatedUser): Promise<void> {
    const now = this.clock.now();
    await this.uow.run((tx) =>
      this.sessions.revoke(tx, { id: user.sessionId, userId: user.id }, 'LOGOUT', now),
    );
  }

  async logoutAll(user: AuthenticatedUser): Promise<void> {
    const now = this.clock.now();
    await this.uow.run((tx) => this.sessions.revokeAll(tx, user.id, 'LOGOUT_ALL', now));
  }

  /** Sessões abertas do usuário, a usada mais recentemente primeiro. */
  async listActive(user: AuthenticatedUser): Promise<ActiveSession[]> {
    const now = this.clock.now();
    const rows = await this.uow.run((tx) => this.sessions.listActive(tx, user.id, now));
    return rows.map((row) => ({
      id: row.id,
      client: row.client,
      userAgent: row.userAgent,
      createdAt: row.createdAt,
      lastUsedAt: row.lastUsedAt,
      current: row.id === user.sessionId,
    }));
  }

  /** Encerra uma sessão do próprio usuário; de outro usuário ou já encerrada responde 404. */
  async revoke(user: AuthenticatedUser, sessionId: string): Promise<void> {
    const now = this.clock.now();
    const revoked = await this.uow.run((tx) =>
      this.sessions.revoke(tx, { id: sessionId, userId: user.id }, 'LOGOUT', now),
    );
    if (!revoked) throw new NotFoundError();
  }

  private async rotate(tx: TransactionContext, token: string, now: Date): Promise<RefreshOutcome> {
    const stored = await this.refreshTokens.findByHash(tx, hashRefreshToken(token));
    if (!stored) return { kind: 'invalid' };
    const session = await this.sessions.findActive(tx, stored.sessionId, now);
    if (!session) return { kind: 'invalid' };

    if (stored.usedAt || !(await this.refreshTokens.consume(tx, stored.id, now))) {
      await this.sessions.revoke(tx, { id: session.id, userId: session.userId }, 'REUSE', now);
      return { kind: 'reused' };
    }
    if (stored.expiresAt <= now) return { kind: 'invalid' };

    const user = await this.users.findById(tx, session.userId);
    if (!user || user.deletedAt) return { kind: 'invalid' };

    const expiresAt = this.idleDeadline(session.client, now);
    await this.sessions.touch(tx, session.id, now, expiresAt);
    const refreshToken = await this.addRefreshToken(tx, session.id, now, expiresAt);
    return {
      kind: 'rotated',
      user: { id: user.id, role: user.role },
      sessionId: session.id,
      refreshToken,
    };
  }

  private async addRefreshToken(
    tx: TransactionContext,
    sessionId: string,
    now: Date,
    expiresAt: Date,
  ): Promise<string> {
    const token = newRefreshToken();
    await this.refreshTokens.create(tx, {
      id: this.ids.next(),
      sessionId,
      tokenHash: hashRefreshToken(token),
      now,
      expiresAt,
    });
    return token;
  }

  private async pair(
    user: { id: string; role: Role },
    sessionId: string,
    refreshToken: string,
  ): Promise<IssuedTokens> {
    const access = await this.accessTokens.sign({ id: user.id, role: user.role, sessionId });
    return { accessToken: access.token, expiresIn: access.expiresIn, refreshToken };
  }

  private idleDeadline(client: ClientKind, now: Date): Date {
    return new Date(now.getTime() + SESSION_IDLE_TTL_MS[client]);
  }
}
