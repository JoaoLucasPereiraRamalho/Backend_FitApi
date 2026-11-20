import { DomainError } from '../../shared-kernel/errors/index.js';

export class InviteUsedError extends DomainError {
  constructor() {
    super('INVITE_USED', 'Este convite já foi usado.');
  }
}

export class InviteExpiredError extends DomainError {
  constructor() {
    super('INVITE_EXPIRED', 'Este convite expirou; peça um novo ao treinador.');
  }
}

export class InviteRevokedError extends DomainError {
  constructor() {
    super('INVITE_REVOKED', 'Este convite foi cancelado pelo treinador.');
  }
}
