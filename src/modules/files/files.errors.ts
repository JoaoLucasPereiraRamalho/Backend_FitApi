import { DomainError } from '../../shared-kernel/errors/index.js';

export class FileTooLargeError extends DomainError {
  constructor(maxBytes: number) {
    super('FILE_TOO_LARGE', 'Arquivo acima do tamanho permitido.', [{ maxBytes }]);
  }
}

export class UnsupportedMediaTypeError extends DomainError {
  constructor(accepted: readonly string[]) {
    super('UNSUPPORTED_MEDIA_TYPE', 'Tipo de arquivo não aceito.', [{ accepted }]);
  }
}

/** Confirmação antes de o arquivo chegar ao armazenamento. */
export class FileNotUploadedError extends DomainError {
  constructor() {
    super('NOT_FOUND', 'O arquivo ainda não foi enviado.');
  }
}
