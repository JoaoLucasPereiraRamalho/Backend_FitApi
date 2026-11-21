import { Injectable } from '@nestjs/common';
import type { RecurringJob } from '../../platform/queue/index.js';
import { FilesCleanup } from './files-cleanup.js';

/** De hora em hora, remove os envios não confirmados há mais de 24 h. */
@Injectable()
export class FilesCleanupJob implements RecurringJob {
  readonly name = 'files-cleanup';
  readonly cron = '0 * * * *';

  constructor(private readonly cleanup: FilesCleanup) {}

  run(): Promise<number> {
    return this.cleanup.removeAbandonedUploads();
  }
}
