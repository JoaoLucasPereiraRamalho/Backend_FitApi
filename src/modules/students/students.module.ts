import { Module } from '@nestjs/common';
import { StudentsPersonalData } from './students-personal-data.js';
import { ExecutionModule } from '../execution/index.js';
import { IdentityModule } from '../identity/index.js';
import { LinkingModule } from '../linking/index.js';
import { AnamnesisController } from './anamnesis.controller.js';
import { AnamnesisRepository } from './anamnesis.repository.js';
import { AnamnesisService } from './anamnesis.service.js';
import { BodyMeasurementsController } from './body-measurements.controller.js';
import { BodyMeasurementsRepository } from './body-measurements.repository.js';
import { BodyMeasurementsService } from './body-measurements.service.js';
import { HealthDataAccessRepository } from './health-data-access.repository.js';
import { HealthDataAudit } from './health-data-audit.js';
import { PrivacyController } from './privacy.controller.js';
import { PrivacyService } from './privacy.service.js';
import { StudentOverviewService } from './student-overview.service.js';
import { StudentProfileController } from './student-profile.controller.js';
import { StudentRoster } from './student-roster.js';
import { StudentsListController } from './students-list.controller.js';
import { StudentsListService } from './students-list.service.js';
import { TrainerHealthController } from './trainer-health.controller.js';
import { TrainerNotesRepository } from './trainer-notes.repository.js';
import { TrainerNotesService } from './trainer-notes.service.js';

@Module({
  imports: [IdentityModule, LinkingModule, ExecutionModule],
  controllers: [
    AnamnesisController,
    TrainerHealthController,
    PrivacyController,
    BodyMeasurementsController,
    StudentProfileController,
    StudentsListController,
  ],
  providers: [
    StudentsPersonalData,
    AnamnesisRepository,
    AnamnesisService,
    HealthDataAccessRepository,
    HealthDataAudit,
    PrivacyService,
    BodyMeasurementsRepository,
    BodyMeasurementsService,
    StudentOverviewService,
    TrainerNotesRepository,
    TrainerNotesService,
    StudentsListService,
    StudentRoster,
  ],
  exports: [StudentsPersonalData, StudentRoster, HealthDataAudit],
})
export class StudentsModule {}
