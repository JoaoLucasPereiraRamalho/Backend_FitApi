import { Inject, Injectable } from '@nestjs/common';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/index.js';
import { ForbiddenRoleError, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import {
  ACCEPTED_TYPES,
  detectContentType,
  MAX_FILE_BYTES,
  SIGNATURE_BYTES,
} from './file-types.js';
import {
  toFileResponse,
  type DownloadUrlResponse,
  type FileResponse,
  type UploadTargetResponse,
} from './file.mapper.js';
import {
  FileNotUploadedError,
  FileTooLargeError,
  UnsupportedMediaTypeError,
} from './files.errors.js';
import { FilesRepository } from './files.repository.js';
import { LinkingQueries } from '../linking/index.js';
import type { RequestUploadInput } from './schemas/files.schema.js';

/** Tempo para o cliente começar o envio depois de pedir a URL. */
const UPLOAD_URL_TTL_SECONDS = 15 * 60;
/** Download assinado vale poucos minutos (API.md, seção 9). */
const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;

@Injectable()
export class FilesService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly files: FilesRepository,
    private readonly linking: LinkingQueries,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  /**
   * Primeira etapa do envio: registra o arquivo como pendente e devolve a URL assinada presa ao
   * tipo e ao tamanho declarados. Documento para o aluno é só do treinador; envio do próprio aluno
   * (exame, foto) é só do aluno; anexo de chat é de qualquer um dos dois.
   */
  async requestUpload(
    user: AuthenticatedUser,
    input: RequestUploadInput,
  ): Promise<UploadTargetResponse> {
    if (input.purpose === 'STUDENT_DOCUMENT' && user.role !== 'TRAINER') {
      throw new ForbiddenRoleError();
    }
    if (input.purpose === 'STUDENT_UPLOAD' && user.role !== 'STUDENT') {
      throw new ForbiddenRoleError();
    }
    const accepted = ACCEPTED_TYPES[input.purpose];
    if (!accepted.some((type) => type === input.contentType)) {
      throw new UnsupportedMediaTypeError(accepted);
    }
    if (input.sizeBytes > MAX_FILE_BYTES) throw new FileTooLargeError(MAX_FILE_BYTES);

    const now = this.clock.now();
    const id = this.ids.next();
    // Sem o nome original na chave: ele pode conter dado pessoal e fica só no banco.
    const storageKey = `${input.purpose.toLowerCase()}/${user.id}/${id}`;
    const target = await this.storage.presignUpload({
      key: storageKey,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
      expiresInSeconds: UPLOAD_URL_TTL_SECONDS,
    });
    await this.uow.run((tx) =>
      this.files.create(tx, {
        id,
        ownerId: user.id,
        purpose: input.purpose,
        storageKey,
        fileName: input.fileName,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        createdAt: now,
      }),
    );
    return {
      fileId: id,
      uploadUrl: target.url,
      headers: target.headers,
      expiresAt: new Date(now.getTime() + UPLOAD_URL_TTL_SECONDS * 1000).toISOString(),
    };
  }

  /**
   * Segunda etapa: confere no armazenamento o tamanho e o tipo real (pelos primeiros bytes). Só
   * então o arquivo fica READY e pode ser usado. Conteúdo recusado é apagado na hora; repetir a
   * confirmação de um arquivo pronto devolve o mesmo resultado.
   */
  async complete(user: AuthenticatedUser, fileId: string): Promise<FileResponse> {
    const file = await this.uow.run((tx) => this.files.findOwned(tx, fileId, user.id));
    if (!file) throw new NotFoundError();
    if (file.status === 'READY') return toFileResponse(file);

    const stored = await this.storage.head(file.storageKey);
    if (!stored) throw new FileNotUploadedError();
    if (stored.sizeBytes > MAX_FILE_BYTES || stored.sizeBytes > file.sizeBytes) {
      await this.storage.delete(file.storageKey);
      throw new FileTooLargeError(Math.min(MAX_FILE_BYTES, file.sizeBytes));
    }
    const accepted = ACCEPTED_TYPES[file.purpose];
    const actualType = detectContentType(
      await this.storage.readStart(file.storageKey, SIGNATURE_BYTES),
    );
    if (actualType === null || !accepted.includes(actualType)) {
      await this.storage.delete(file.storageKey);
      throw new UnsupportedMediaTypeError(accepted);
    }

    const ready = await this.uow.run(async (tx) => {
      const updated = await this.files.markReady(tx, file.id, {
        contentType: actualType,
        sizeBytes: stored.sizeBytes,
        completedAt: this.clock.now(),
      });
      return updated ?? this.files.findOwned(tx, file.id, user.id);
    });
    if (!ready) throw new NotFoundError();
    return toFileResponse(ready);
  }

  /**
   * URL assinada de leitura, só para quem pode ver o arquivo: o dono ou quem tem vínculo ativo
   * com ele (treinador do aluno dono, ou aluno do treinador dono). Mídia de exercício base chega
   * aos clientes pelo detalhe do exercício (library), não por aqui. Qualquer outro caso é 404.
   */
  async downloadUrl(user: AuthenticatedUser, fileId: string): Promise<DownloadUrlResponse> {
    const file = await this.uow.run((tx) => this.files.findById(tx, fileId));
    if (!file || file.status !== 'READY' || !(await this.canRead(user, file.ownerId))) {
      throw new NotFoundError();
    }
    const url = await this.storage.presignDownload({
      key: file.storageKey,
      expiresInSeconds: DOWNLOAD_URL_TTL_SECONDS,
      fileName: file.fileName,
    });
    return {
      url,
      expiresAt: new Date(
        this.clock.now().getTime() + DOWNLOAD_URL_TTL_SECONDS * 1000,
      ).toISOString(),
    };
  }

  private async canRead(user: AuthenticatedUser, ownerId: string): Promise<boolean> {
    if (user.id === ownerId) return true;
    return user.role === 'TRAINER'
      ? this.linking.isTrainerOf(user.id, ownerId)
      : this.linking.isTrainerOf(ownerId, user.id);
  }
}
