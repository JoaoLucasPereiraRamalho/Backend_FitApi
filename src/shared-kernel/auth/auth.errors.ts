import { DomainError } from '../errors/index.js';

export class UnauthenticatedError extends DomainError {
  constructor() {
    super('UNAUTHENTICATED', 'É preciso entrar para acessar este recurso.');
  }
}

/** O cliente reconhece pelo código e chama POST /auth/refresh antes de repetir. */
export class AccessTokenExpiredError extends DomainError {
  constructor() {
    super('TOKEN_EXPIRED', 'A sessão expirou; renove o acesso.');
  }
}
