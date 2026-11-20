import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { InviteAcceptanceController } from './invite-acceptance.controller.js';
import { InviteLookupController } from './invite-lookup.controller.js';
import { InviteRedemption } from './invite-redemption.js';
import { InvitesController } from './invites.controller.js';
import { InvitesRepository } from './invites.repository.js';
import { InvitesService } from './invites.service.js';
import { LinksRepository } from './links.repository.js';
import { LinksService } from './links.service.js';
import { StudentOnboardingService } from './student-onboarding.service.js';
import { StudentRegistrationController } from './student-registration.controller.js';

@Module({
  imports: [IdentityModule],
  controllers: [
    InviteLookupController,
    InviteAcceptanceController,
    InvitesController,
    StudentRegistrationController,
  ],
  providers: [
    InvitesService,
    InvitesRepository,
    LinksRepository,
    LinksService,
    InviteRedemption,
    StudentOnboardingService,
  ],
})
export class LinkingModule {}
