import type { Role } from '../types/index.js';

/** Quem fez a requisição, lido do access token pela guarda. */
export interface AuthenticatedUser {
  id: string;
  role: Role;
}

/** Valida o access token; a implementação (JWT) fica em identity. */
export interface AccessTokenVerifier {
  verify(token: string): Promise<AuthenticatedUser>;
}

export const ACCESS_TOKEN_VERIFIER = Symbol('ACCESS_TOKEN_VERIFIER');
