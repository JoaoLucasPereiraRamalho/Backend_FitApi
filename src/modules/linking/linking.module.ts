import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { InvitesController } from './invites.controller.js';
import { InvitesRepository } from './invites.repository.js';
import { InvitesService } from './invites.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [InvitesController],
  providers: [InvitesService, InvitesRepository],
})
export class LinkingModule {}
