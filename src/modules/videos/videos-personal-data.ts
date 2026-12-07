import { Inject, Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../platform/database/index.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/index.js';
import { VideosRepository } from './videos.repository.js';

/**
 * Vídeos de técnica na exportação e na exclusão da conta (LGPD). Na exportação vão os dados de cada
 * vídeo; os arquivos ficam no armazenamento e o titular assiste pelo app enquanto a conta existe.
 */
@Injectable()
export class VideosPersonalData {
  readonly section = 'videos';

  constructor(
    private readonly uow: UnitOfWork,
    private readonly videos: VideosRepository,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async collect(user: { id: string; role: 'TRAINER' | 'STUDENT' }): Promise<unknown> {
    if (user.role !== 'STUDENT') return [];
    const videos = await this.uow.run((tx) => this.videos.allOfStudent(tx, user.id));
    return videos
      .filter((video) => video.status !== 'UPLOADING')
      .map((video) => ({
        id: video.id,
        exerciseId: video.exerciseId,
        note: video.note,
        status: video.status,
        durationSeconds: video.durationSeconds,
        sizeBytes: video.sizeBytes,
        enviadoEm: video.submittedAt?.toISOString() ?? null,
        revisadoEm: video.reviewedAt?.toISOString() ?? null,
        comentarioDoTreinador: video.feedback,
      }));
  }

  /**
   * Aluno: apaga os vídeos (arquivo e linha). Treinador: os vídeos são dos alunos e continuam com
   * eles; só o comentário dele sai. Pode rodar de novo: o que já saiu não está mais na lista.
   */
  async erase(user: { id: string; role: 'TRAINER' | 'STUDENT' }): Promise<void> {
    if (user.role === 'STUDENT') {
      const videos = await this.uow.run((tx) => this.videos.allOfStudent(tx, user.id));
      for (const video of videos) {
        if (video.multipartUpload) {
          await this.storage.abortMultipartUpload({
            key: video.storageKey,
            uploadId: video.multipartUpload,
          });
        }
        await this.storage.delete(video.storageKey);
        await this.uow.run((tx) => this.videos.delete(tx, video));
      }
      return;
    }
    await this.uow.run((tx) => this.videos.clearFeedbackOf(tx, user.id));
  }
}
