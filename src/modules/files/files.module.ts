import { Module } from '@nestjs/common';
import { FilesPersonalData } from './files-personal-data.js';
import { LinkingModule } from '../linking/index.js';
import { FilesCleanup } from './files-cleanup.js';
import { FilesCleanupJob } from './files-cleanup.job.js';
import { FileQueries } from './file.queries.js';
import { FilesController } from './files.controller.js';
import { FilesRepository } from './files.repository.js';
import { FilesService } from './files.service.js';
import { StudentFilesController } from './student-files.controller.js';
import { StudentFilesRepository } from './student-files.repository.js';
import { StudentFilesService } from './student-files.service.js';

@Module({
  imports: [LinkingModule],
  controllers: [FilesController, StudentFilesController],
  providers: [
    FilesPersonalData,
    FilesService,
    FilesRepository,
    FilesCleanup,
    FilesCleanupJob,
    FileQueries,
    StudentFilesRepository,
    StudentFilesService,
  ],
  exports: [FilesPersonalData, FilesCleanup, FilesCleanupJob, FileQueries],
})
export class FilesModule {}
