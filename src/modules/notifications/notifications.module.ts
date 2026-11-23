import { Module } from '@nestjs/common';
import { NotificationsPersonalData } from './notifications-personal-data.js';
import { IdentityModule } from '../identity/index.js';
import { PushDelivery } from './push-delivery.js';
import { WorkoutReminderJob, WorkoutReminders } from './workout-reminders.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsRepository } from './notifications.repository.js';
import { NotificationsService } from './notifications.service.js';
import { Notifier } from './notifier.js';
import { NotificationsRetentionJob } from './notifications-retention.job.js';

@Module({
  imports: [IdentityModule],
  controllers: [NotificationsController],
  providers: [
    NotificationsPersonalData,
    NotificationsRepository,
    NotificationsService,
    Notifier,
    PushDelivery,
    WorkoutReminders,
    WorkoutReminderJob,
    NotificationsRetentionJob,
  ],
  exports: [
    NotificationsPersonalData,
    Notifier,
    PushDelivery,
    WorkoutReminderJob,
    NotificationsRetentionJob,
  ],
})
export class NotificationsModule {}
