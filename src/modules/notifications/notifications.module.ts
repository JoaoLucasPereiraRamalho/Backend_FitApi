import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsRepository } from './notifications.repository.js';
import { NotificationsService } from './notifications.service.js';
import { Notifier } from './notifier.js';

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsRepository, NotificationsService, Notifier],
  exports: [Notifier],
})
export class NotificationsModule {}
