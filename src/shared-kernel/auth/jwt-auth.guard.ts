import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  ACCESS_TOKEN_VERIFIER,
  type AccessTokenVerifier,
  type AuthenticatedUser,
} from './authenticated-user.js';
import { UnauthenticatedError } from './auth.errors.js';
import { IS_PUBLIC } from './decorators.js';

interface GuardedRequest {
  headers: Record<string, string | string[] | undefined>;
  user?: AuthenticatedUser;
  raw?: { user?: { id: string } };
}

const BEARER = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/;

/**
 * Guarda global: toda rota exige `Authorization: Bearer <access token>`, menos as marcadas com
 * @Public(). Negar por padrão evita que uma rota nova fique aberta por esquecimento.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(ACCESS_TOKEN_VERIFIER) private readonly verifier: AccessTokenVerifier,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // O WebSocket (/v1/ws) autentica na primeira mensagem e tem limite próprio (RealtimeGateway).
    if (context.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<GuardedRequest>();
    const header = request.headers.authorization;
    const match = typeof header === 'string' ? BEARER.exec(header) : null;
    if (!match?.[1]) throw new UnauthenticatedError();

    const user = await this.verifier.verify(match[1]);
    request.user = user;
    // O log de requisição (pino-http) lê o userId da requisição crua.
    if (request.raw) request.raw.user = { id: user.id };
    return true;
  }
}
