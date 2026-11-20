import type { ClientKind, Role } from '../../generated/prisma/client.js';

export interface IssuedTokens {
  accessToken: string;
  /** Validade do access token em segundos. */
  expiresIn: number;
  refreshToken: string;
}

/** De onde vem o login: decide o prazo da sessão e, na web, a entrega do refresh em cookie. */
export interface SessionContext {
  client: ClientKind;
  userAgent: string | null;
}

/** Emissão dos tokens de sessão depois do login (implementada por SessionsService). */
export interface TokenIssuer {
  issue(user: { id: string; role: Role }, context: SessionContext): Promise<IssuedTokens>;
}

export const TOKEN_ISSUER = Symbol('TOKEN_ISSUER');
