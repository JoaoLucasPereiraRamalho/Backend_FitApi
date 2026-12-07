import type { NotificationType } from '../../generated/prisma/client.js';
import type { NotificationPreferences } from '../identity/index.js';

type Category = keyof NotificationPreferences['categories'];

/** Qual preferência liga cada tipo. Tipo sem categoria (alertas do treinador) sempre vai. */
const CATEGORY: Partial<Record<NotificationType, Category>> = {
  NEW_MESOCYCLE: 'newWorkout',
  TRAINER_MESSAGE: 'messages',
  STUDENT_MESSAGE: 'messages',
  VIDEO_SUBMITTED: 'messages',
  VIDEO_REVIEWED: 'messages',
  WORKOUT_REMINDER: 'workoutReminder',
  STREAK_AT_RISK: 'streakAtRisk',
  STREAK_BROKEN: 'streakAtRisk',
  WEEK_COMPLETED: 'achievements',
  BADGE_UNLOCKED: 'achievements',
};

const minutes = (time: string) => {
  const [hour, minute] = time.split(':').map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
};

/** Horário silencioso [início, fim), que pode atravessar a meia-noite (ex.: 22:00 às 08:00). */
export function inQuietHours(
  quiet: NotificationPreferences['quietHours'],
  localMinute: number,
): boolean {
  if (!quiet) return false;
  const start = minutes(quiet.start);
  const end = minutes(quiet.end);
  return start < end
    ? localMinute >= start && localMinute < end
    : localMinute >= start || localMinute < end;
}

export type PushDecision = { push: true } | { push: false; reason: 'CATEGORY_OFF' | 'QUIET_HOURS' };

/**
 * Se a notificação vira push agora. A notificação dentro do app é criada sempre; a preferência só
 * decide o push (categoria desligada ou horário silencioso no fuso do usuário).
 */
export function shouldNotify(
  preferences: NotificationPreferences,
  type: NotificationType,
  localMinute: number,
): PushDecision {
  const category = CATEGORY[type];
  if (category && !preferences.categories[category]) return { push: false, reason: 'CATEGORY_OFF' };
  if (inQuietHours(preferences.quietHours, localMinute))
    return { push: false, reason: 'QUIET_HOURS' };
  return { push: true };
}
