import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import { OBJECT_STORAGE, type ObjectStorage } from '../../platform/storage/index.js';
import type { RecurringJob } from '../../platform/queue/index.js';
import { IdentityQueries } from '../identity/index.js';
import { VideosRepository } from './videos.repository.js';

const BATCH_SIZE = 100;
const HOUR_MS = 3_600_000;

/**
 * De hora em hora, descarta envios em partes parados há mais de videoUploadExpiresHours: cancela o
 * envio no armazenamento (as partes ocupam espaço até isso) e apaga a linha.
 */
@Injectable()
export class VideoUploadsCleanupJob implements RecurringJob {
  readonly name = 'videos-upload-cleanup';
  readonly cron = '20 * * * *';
  private readonly logger = new Logger(VideoUploadsCleanupJob.name);

  constructor(
    private readonly uow: UnitOfWork,
    private readonly videos: VideosRepository,
    private readonly identity: IdentityQueries,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async run(): Promise<number> {
    const { videoUploadExpiresHours } = await this.identity.getVideoSettings();
    const before = new Date(this.clock.now().getTime() - videoUploadExpiresHours * HOUR_MS);
    let removed = 0;
    for (;;) {
      const stale = await this.uow.run((tx) => this.videos.staleUploads(tx, before, BATCH_SIZE));
      for (const video of stale) {
        if (video.multipartUpload) {
          await this.storage.abortMultipartUpload({
            key: video.storageKey,
            uploadId: video.multipartUpload,
          });
        }
        await this.uow.run((tx) => this.videos.delete(tx, video));
        removed += 1;
      }
      if (stale.length < BATCH_SIZE) break;
    }
    if (removed > 0) this.logger.log({ msg: 'envios de vídeo descartados', removed });
    return removed;
  }
}
