import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { PushDelivery } from './push-delivery.js';
import { WorkoutReminderJob, WorkoutReminders } from './workout-reminders.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsRepository } from './notifications.repository.js';
import { NotificationsService } from './notifications.service.js';
import { Notifier } from './notifier.js';

@Module({
  imports: [IdentityModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsRepository,
    NotificationsService,
    Notifier,
    PushDelivery,
    WorkoutReminders,
    WorkoutReminderJob,
  ],
  exports: [Notifier, PushDelivery, WorkoutReminderJob],
})
export class NotificationsModule {}
