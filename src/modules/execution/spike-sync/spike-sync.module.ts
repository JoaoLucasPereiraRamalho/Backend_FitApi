import { Module } from '@nestjs/common';
import { SpikePowerSyncAuthController, SpikePowerSyncKeys } from './powersync-auth.controller.js';
import { PushMutationsService } from './push-mutations.service.js';
import { SyncController } from './sync.controller.js';

@Module({
  controllers: [SyncController, SpikePowerSyncAuthController],
  providers: [PushMutationsService, SpikePowerSyncKeys],
})
export class SpikeSyncModule {}
