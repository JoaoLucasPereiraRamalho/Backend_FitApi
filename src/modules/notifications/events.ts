/** Notificação criada no app; o consumidor manda a push se as preferências deixarem. */
export const NOTIFICATION_CREATED = 'NotificationCreated';

export interface NotificationCreatedPayload {
  [key: string]: string;
  notificationId: string;
  userId: string;
  type: string;
}
