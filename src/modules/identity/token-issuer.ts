import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Role } from '../../generated/prisma/client.js';
import { AccessTokens } from './access-tokens.js';

export interface IssuedTokens {
  accessToken: string;
  /** Validade do access token em segundos. */
  expiresIn: number;
  refreshToken: string;
}

/** Emissão dos tokens de sessão depois do login. */
export interface TokenIssuer {
  issue(user: { id: string; role: Role }): Promise<IssuedTokens>;
}

export const TOKEN_ISSUER = Symbol('TOKEN_ISSUER');

/**
 * Access token JWT real. O refresh ainda é um valor aleatório que nenhuma rota aceita; a
 * rotação com sessão vem na Parte 2 do FT-10.
 */
@Injectable()
export class JwtTokenIssuer implements TokenIssuer {
  constructor(private readonly accessTokens: AccessTokens) {}

  async issue(user: { id: string; role: Role }): Promise<IssuedTokens> {
    const access = await this.accessTokens.sign(user);
    return {
      accessToken: access.token,
      expiresIn: access.expiresIn,
      refreshToken: `rt_${randomBytes(32).toString('base64url')}`,
    };
  }
}
