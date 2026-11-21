import { Module } from '@nestjs/common';
import { LinkingModule } from '../linking/index.js';
import { FilesCleanup } from './files-cleanup.js';
import { FilesCleanupJob } from './files-cleanup.job.js';
import { FilesController } from './files.controller.js';
import { FilesRepository } from './files.repository.js';
import { FilesService } from './files.service.js';

@Module({
  imports: [LinkingModule],
  controllers: [FilesController],
  providers: [FilesService, FilesRepository, FilesCleanup, FilesCleanupJob],
  exports: [FilesCleanup, FilesCleanupJob],
})
export class FilesModule {}
