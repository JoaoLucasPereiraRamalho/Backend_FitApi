import { Module } from '@nestjs/common';
import { LinkingPersonalData } from './linking-personal-data.js';
import { IdentityModule } from '../identity/index.js';
import { InviteAcceptanceController } from './invite-acceptance.controller.js';
import { InviteLookupController } from './invite-lookup.controller.js';
import { InviteRedemption } from './invite-redemption.js';
import { InvitesController } from './invites.controller.js';
import { InvitesRepository } from './invites.repository.js';
import { InvitesService } from './invites.service.js';
import { LinksController } from './links.controller.js';
import { LinkingQueries } from './linking.queries.js';
import { LinksRepository } from './links.repository.js';
import { LinksService } from './links.service.js';
import { StudentOnboardingService } from './student-onboarding.service.js';
import { StudentOwnershipGuard } from './student-ownership.guard.js';
import { StudentRegistrationController } from './student-registration.controller.js';

@Module({
  imports: [IdentityModule],
  controllers: [
    InviteLookupController,
    InviteAcceptanceController,
    InvitesController,
    LinksController,
    StudentRegistrationController,
  ],
  providers: [
    LinkingPersonalData,
    InvitesService,
    InvitesRepository,
    LinksRepository,
    LinksService,
    InviteRedemption,
    StudentOnboardingService,
    LinkingQueries,
    StudentOwnershipGuard,
  ],
  exports: [LinkingPersonalData, LinkingQueries, StudentOwnershipGuard],
})
export class LinkingModule {}
