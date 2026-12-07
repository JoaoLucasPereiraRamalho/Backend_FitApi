import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { LibraryModule } from '../library/index.js';
import { LinkingModule } from '../linking/index.js';
import { StudentVideosController } from './student-videos.controller.js';
import { TrainerVideosController } from './trainer-videos.controller.js';
import { VideoPartitionsJob } from './video-partitions.job.js';
import { VideoUploadsCleanupJob } from './video-uploads-cleanup.job.js';
import { VideosPersonalData } from './videos-personal-data.js';
import { VideosRepository } from './videos.repository.js';
import { VideosService } from './videos.service.js';

@Module({
  imports: [IdentityModule, LinkingModule, LibraryModule],
  controllers: [StudentVideosController, TrainerVideosController],
  providers: [
    VideosRepository,
    VideosService,
    VideoPartitionsJob,
    VideoUploadsCleanupJob,
    VideosPersonalData,
  ],
  exports: [VideoPartitionsJob, VideoUploadsCleanupJob, VideosPersonalData],
})
export class VideosModule {}
