import { randomBytes } from 'node:crypto';
import type { Role } from '../../generated/prisma/client.js';

export interface IssuedTokens {
  accessToken: string;
  /** Validade do access token em segundos. */
  expiresIn: number;
  refreshToken: string;
}

/** Emissão dos tokens de sessão depois do login. A implementação real (JWT e refresh) é do FT-10. */
export interface TokenIssuer {
  issue(user: { id: string; role: Role }): Promise<IssuedTokens>;
}

export const TOKEN_ISSUER = Symbol('TOKEN_ISSUER');

/**
 * Provisória até o FT-10: devolve valores aleatórios no formato do contrato, que nenhuma rota
 * aceita (ainda não há guarda de autenticação) e que não ficam guardados.
 */
export class ProvisionalTokenIssuer implements TokenIssuer {
  issue(): Promise<IssuedTokens> {
    return Promise.resolve({
      accessToken: `provisional.${randomBytes(24).toString('base64url')}`,
      expiresIn: 900,
      refreshToken: `rt_provisional_${randomBytes(24).toString('base64url')}`,
    });
  }
}
