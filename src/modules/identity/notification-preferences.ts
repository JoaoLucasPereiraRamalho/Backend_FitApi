import type { NotificationPreference } from '../../generated/prisma/client.js';
import type { Weekday } from '../../shared-kernel/types/index.js';

/** Preferências de notificação já com os padrões aplicados (API pública para notifications). */
export interface NotificationPreferences {
  categories: {
    newWorkout: boolean;
    messages: boolean;
    workoutReminder: boolean;
    streakAtRisk: boolean;
    achievements: boolean;
  };
  workoutReminder: { time: string | null; weekdays: Weekday[] };
  quietHours: { start: string; end: string } | null;
  messagePreview: boolean;
}

const WEEKDAYS: readonly Weekday[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const pad = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/** Padrões de quem nunca mudou nada; o horário silencioso vem de system_settings. */
export function defaultPreferences(quiet: {
  startHour: number;
  endHour: number;
}): NotificationPreferences {
  return {
    categories: {
      newWorkout: true,
      messages: true,
      workoutReminder: true,
      streakAtRisk: true,
      achievements: true,
    },
    workoutReminder: { time: null, weekdays: [] },
    quietHours:
      quiet.startHour === quiet.endHour
        ? null
        : { start: pad(quiet.startHour), end: pad(quiet.endHour) },
    messagePreview: true,
  };
}

export function toPreferences(row: NotificationPreference): NotificationPreferences {
  return {
    categories: {
      newWorkout: row.newWorkout,
      messages: row.messages,
      workoutReminder: row.workoutReminder,
      streakAtRisk: row.streakAtRisk,
      achievements: row.achievements,
    },
    workoutReminder: {
      time: row.reminderTime,
      weekdays: WEEKDAYS.filter((day) => row.reminderWeekdays.includes(day)),
    },
    quietHours:
      row.quietHoursStart && row.quietHoursEnd
        ? { start: row.quietHoursStart, end: row.quietHoursEnd }
        : null,
    messagePreview: row.messagePreview,
  };
}
