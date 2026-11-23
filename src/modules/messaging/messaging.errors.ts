import { DomainError } from '../../shared-kernel/errors/index.js';

/** Vínculo encerrado: a conversa fica só para leitura (RN02). */
export class ConversationReadOnlyError extends DomainError {
  constructor() {
    super('LINK_NOT_ACTIVE', 'O vínculo foi encerrado: a conversa é só para leitura.');
  }
}

/** O mesmo messageId com outro conteúdo (ou em outra conversa). */
export class MessageIdConflictError extends DomainError {
  constructor() {
    super('IDEMPOTENCY_CONFLICT', 'Este messageId já foi usado para outra mensagem.');
  }
}
