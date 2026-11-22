import { Module } from '@nestjs/common';
import { PrescriptionModule } from '../prescription/index.js';
import { StudentsModule } from '../students/index.js';
import { DashboardController } from './api/dashboard.controller.js';
import { GetDashboardQuery } from './application/get-dashboard.query.js';
import { DASHBOARD_READER } from './application/ports/dashboard.reader.js';
import { PrismaDashboardReader } from './infrastructure/prisma-dashboard.reader.js';
import { ProgressController } from './api/progress.controller.js';
import { TimelineController } from './api/timeline.controller.js';
import { GetProgressQuery } from './application/get-progress.query.js';
import { PERFORMED_SETS_READER } from './application/ports/performed-sets.reader.js';
import { PrismaPerformedSetsReader } from './infrastructure/prisma-performed-sets.reader.js';
import { GetTimelineQuery } from './application/get-timeline.query.js';
import { TIMELINE_READER } from './application/ports/timeline.reader.js';
import { PrismaTimelineReader } from './infrastructure/prisma-timeline.reader.js';

@Module({
  imports: [StudentsModule, PrescriptionModule],
  controllers: [TimelineController, ProgressController, DashboardController],
  providers: [
    { provide: TIMELINE_READER, useClass: PrismaTimelineReader },
    { provide: PERFORMED_SETS_READER, useClass: PrismaPerformedSetsReader },
    GetTimelineQuery,
    GetProgressQuery,
    { provide: DASHBOARD_READER, useClass: PrismaDashboardReader },
    GetDashboardQuery,
  ],
})
export class ProgressModule {}
