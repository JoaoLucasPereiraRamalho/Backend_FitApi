import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../platform/database/index.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/index.js';
import { FilesRepository } from './files.repository.js';

/** Mídia já liberada, com a URL de leitura assinada. */
export interface SignedMedia {
  url: string;
  contentType: string;
}

/** Leitura assinada de mídia de exercício (vale um pouco mais que um download avulso). */
const MEDIA_URL_TTL_SECONDS = 60 * 60;

/** Consultas de arquivos para outros módulos (API pública, via index.ts). */
@Injectable()
export class FileQueries {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly files: FilesRepository,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  /**
   * URLs de leitura dos arquivos prontos, por id. Não confere quem lê: quem chama já decidiu que
   * o recurso dono do arquivo é visível (ex.: library, para a mídia de um exercício visível).
   */
  async signedMedia(fileIds: string[]): Promise<Map<string, SignedMedia>> {
    const unique = [...new Set(fileIds)];
    if (unique.length === 0) return new Map();
    const files = await this.uow.run((tx) => this.files.findReadyByIds(tx, unique));
    const entries = await Promise.all(
      files.map(
        async (file) =>
          [
            file.id,
            {
              url: await this.storage.presignDownload({
                key: file.storageKey,
                expiresInSeconds: MEDIA_URL_TTL_SECONDS,
              }),
              contentType: file.contentType,
            },
          ] as const,
      ),
    );
    return new Map(entries);
  }

  /** Arquivo de mídia de exercício já confirmado e do próprio usuário (pronto para anexar). */
  async isUsableExerciseMedia(fileId: string, ownerId: string): Promise<boolean> {
    const file = await this.uow.run((tx) => this.files.findOwned(tx, fileId, ownerId));
    return file?.status === 'READY' && file.purpose === 'EXERCISE_MEDIA';
  }
}
