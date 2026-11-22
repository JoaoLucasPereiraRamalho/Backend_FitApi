import { Module } from '@nestjs/common';
import { StudentsModule } from '../students/index.js';
import { TimelineController } from './api/timeline.controller.js';
import { GetTimelineQuery } from './application/get-timeline.query.js';
import { TIMELINE_READER } from './application/ports/timeline.reader.js';
import { PrismaTimelineReader } from './infrastructure/prisma-timeline.reader.js';

@Module({
  imports: [StudentsModule],
  controllers: [TimelineController],
  providers: [{ provide: TIMELINE_READER, useClass: PrismaTimelineReader }, GetTimelineQuery],
})
export class ProgressModule {}
