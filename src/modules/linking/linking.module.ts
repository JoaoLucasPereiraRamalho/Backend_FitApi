import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { InviteLookupController } from './invite-lookup.controller.js';
import { InvitesController } from './invites.controller.js';
import { InvitesRepository } from './invites.repository.js';
import { InvitesService } from './invites.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [InviteLookupController, InvitesController],
  providers: [InvitesService, InvitesRepository],
})
export class LinkingModule {}
