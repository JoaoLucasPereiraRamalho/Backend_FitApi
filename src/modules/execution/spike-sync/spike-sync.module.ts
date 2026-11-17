import { Module } from '@nestjs/common';
import { PushMutationsService } from './push-mutations.service.js';
import { SyncController } from './sync.controller.js';

@Module({
  controllers: [SyncController],
  providers: [PushMutationsService],
})
export class SpikeSyncModule {}
