import { DomainError } from '../../shared-kernel/errors/index.js';

export class NoActiveTrainerError extends DomainError {
  constructor() {
    super('LINK_NOT_ACTIVE', 'Você precisa de um treinador vinculado para enviar vídeos.');
  }
}

export class VideoNotUploadingError extends DomainError {
  constructor() {
    super('VIDEO_NOT_UPLOADING', 'Este vídeo já foi enviado ou cancelado.');
  }
}

export class VideoUploadIncompleteError extends DomainError {
  constructor(missingParts: number[]) {
    super('VIDEO_UPLOAD_INCOMPLETE', 'Ainda faltam partes do vídeo.', [{ missingParts }]);
  }
}

export class VideoDailyLimitError extends DomainError {
  constructor(retryAfterSeconds: number) {
    super('VIDEO_DAILY_LIMIT', 'Você atingiu o limite de vídeos por dia.', [{ retryAfterSeconds }]);
  }
}

export class VideoTooLargeError extends DomainError {
  constructor(maxBytes: number) {
    super('FILE_TOO_LARGE', 'Vídeo acima do tamanho permitido.', [{ maxBytes }]);
  }
}

export class UnsupportedVideoError extends DomainError {
  constructor(accepted: readonly string[]) {
    super('UNSUPPORTED_MEDIA_TYPE', 'Formato de vídeo não aceito.', [{ accepted }]);
  }
}
