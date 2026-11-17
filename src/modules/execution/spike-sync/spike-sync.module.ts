import { Module } from '@nestjs/common';
import { SpikePowerSyncAuthController, SpikePowerSyncKeys } from './powersync-auth.controller.js';
import { PushMutationsService } from './push-mutations.service.js';
import { SpikeStatsController } from './spike-stats.controller.js';
import { SyncController } from './sync.controller.js';

@Module({
  controllers: [SyncController, SpikePowerSyncAuthController, SpikeStatsController],
  providers: [PushMutationsService, SpikePowerSyncKeys],
})
export class SpikeSyncModule {}
