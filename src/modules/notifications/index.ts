// API pública do módulo notifications: só o que outros módulos podem usar.
export { NotificationsModule } from './notifications.module.js';
export { Notifier, type NotifyCommand } from './notifier.js';
export { NOTIFICATION_CREATED, type NotificationCreatedPayload } from './events.js';
export { PushDelivery, type PushResult } from './push-delivery.js';
export { WorkoutReminderJob } from './workout-reminders.js';
export { NotificationsPersonalData } from './notifications-personal-data.js';
export { NotificationsRetentionJob } from './notifications-retention.job.js';
