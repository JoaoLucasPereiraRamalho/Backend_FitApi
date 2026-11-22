import { DomainError } from '../../../shared-kernel/errors/index.js';

/** Uma sessão em andamento por aluno. */
export class ActiveSessionExistsError extends DomainError {
  constructor(activeSessionId: string | null) {
    super('ACTIVE_SESSION_EXISTS', 'Já existe uma sessão em andamento.', [{ activeSessionId }]);
  }
}

/** Sessão finalizada há mais de sessionEditWindowHours não muda mais. */
export class SessionEditWindowExpiredError extends DomainError {
  constructor(editableUntil: Date) {
    super('SESSION_EDIT_WINDOW_EXPIRED', 'O prazo para alterar esta sessão acabou.', [
      { editableUntil: editableUntil.toISOString() },
    ]);
  }
}

/** Pular, trocar e finalizar só valem com a sessão em andamento. */
export class SessionNotInProgressError extends DomainError {
  constructor() {
    super('SESSION_NOT_IN_PROGRESS', 'A sessão já foi finalizada.');
  }
}
