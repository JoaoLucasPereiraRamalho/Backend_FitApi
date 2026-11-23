import { DomainError } from '../../shared-kernel/errors/index.js';

export class EmailAlreadyExistsError extends DomainError {
  constructor() {
    super('EMAIL_ALREADY_EXISTS', 'Já existe uma conta com este e-mail.');
  }
}

/** E-mail inexistente e senha errada recebem o mesmo erro: a resposta não revela qual foi. */
export class InvalidCredentialsError extends DomainError {
  constructor() {
    super('INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
  }
}

export class AccountLockedError extends DomainError {
  constructor(readonly retryAfterSeconds: number) {
    super('ACCOUNT_LOCKED', 'Conta bloqueada temporariamente por tentativas de login.', [
      { retryAfterSeconds },
    ]);
  }
}

/** Link de verificação ou de redefinição inexistente, vencido ou já usado: a resposta não diz qual. */
export class LinkTokenInvalidError extends DomainError {
  constructor() {
    super('LINK_TOKEN_INVALID', 'Este link é inválido, expirou ou já foi usado.');
  }
}

/** Refresh já trocado usado de novo: a sessão inteira foi revogada e é preciso entrar de novo. */
export class RefreshReusedError extends DomainError {
  constructor() {
    super('REFRESH_REUSED', 'Sessão encerrada por segurança; entre de novo.');
  }
}

/** Refresh por cookie sem o cabeçalho anti-CSRF ou vindo de outra origem. */
export class CsrfRejectedError extends DomainError {
  constructor() {
    super('FORBIDDEN', 'Requisição recusada pela proteção contra CSRF.');
  }
}

/** O cliente mostrou uma versão do documento que já não é a vigente: precisa recarregar. */
export class ConsentVersionOutdatedError extends DomainError {
  constructor(currentVersion: string) {
    super('CONSENT_VERSION_OUTDATED', 'Esta versão do documento não é mais a vigente.', [
      { currentVersion },
    ]);
  }
}

/** Termos e política só deixam de valer com a exclusão da conta. */
export class ConsentNotRevocableError extends DomainError {
  constructor() {
    super(
      'CONSENT_NOT_REVOCABLE',
      'Os termos de uso e a política de privacidade só deixam de valer com a exclusão da conta.',
    );
  }
}

/** Uma exportação por período (system_settings.dataExportCooldownHours). */
export class DataExportTooSoonError extends DomainError {
  constructor(readonly retryAfterSeconds: number) {
    super('DATA_EXPORT_TOO_SOON', 'Você já pediu uma exportação recentemente.', [
      { retryAfterSeconds },
    ]);
  }
}
