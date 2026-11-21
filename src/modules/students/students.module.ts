import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { LinkingModule } from '../linking/index.js';
import { AnamnesisController } from './anamnesis.controller.js';
import { AnamnesisRepository } from './anamnesis.repository.js';
import { AnamnesisService } from './anamnesis.service.js';
import { HealthDataAccessRepository } from './health-data-access.repository.js';
import { HealthDataAudit } from './health-data-audit.js';
import { PrivacyController } from './privacy.controller.js';
import { PrivacyService } from './privacy.service.js';
import { TrainerHealthController } from './trainer-health.controller.js';

@Module({
  imports: [IdentityModule, LinkingModule],
  controllers: [AnamnesisController, TrainerHealthController, PrivacyController],
  providers: [
    AnamnesisRepository,
    AnamnesisService,
    HealthDataAccessRepository,
    HealthDataAudit,
    PrivacyService,
  ],
})
export class StudentsModule {}
