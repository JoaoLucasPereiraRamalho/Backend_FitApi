import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { InviteLookupController } from './invite-lookup.controller.js';
import { InviteRedemption } from './invite-redemption.js';
import { InvitesController } from './invites.controller.js';
import { InvitesRepository } from './invites.repository.js';
import { InvitesService } from './invites.service.js';
import { LinksRepository } from './links.repository.js';
import { StudentOnboardingService } from './student-onboarding.service.js';
import { StudentRegistrationController } from './student-registration.controller.js';

@Module({
  imports: [IdentityModule],
  controllers: [InviteLookupController, InvitesController, StudentRegistrationController],
  providers: [
    InvitesService,
    InvitesRepository,
    LinksRepository,
    InviteRedemption,
    StudentOnboardingService,
  ],
})
export class LinkingModule {}
