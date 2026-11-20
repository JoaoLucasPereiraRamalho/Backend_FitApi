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

export class AlreadyLinkedError extends DomainError {
  constructor() {
    super(
      'ALREADY_LINKED',
      'Você já tem um treinador; encerre o vínculo atual antes de aceitar outro.',
    );
  }
}

export class LinkNotActiveError extends DomainError {
  constructor() {
    super('LINK_NOT_ACTIVE', 'Não há vínculo ativo com um treinador.');
  }
}
