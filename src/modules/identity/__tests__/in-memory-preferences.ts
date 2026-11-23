import type { NotificationPreference } from '../../../generated/prisma/client.js';
import type { NotificationPreferencesRepository } from '../notification-preferences.repository.js';

export class InMemoryPreferences {
  rows = new Map<string, NotificationPreference>();
  timezones = new Map<string, string>();

  readonly repository = {
    find: (_tx: unknown, userId: string) => Promise.resolve(this.copy(this.rows.get(userId))),
    findMany: (_tx: unknown, ids: string[]) =>
      Promise.resolve(
        ids.flatMap((id) => (this.rows.has(id) ? [this.copy(this.rows.get(id))!] : [])),
      ),
    save: (_tx: unknown, row: NotificationPreference) => {
      this.rows.set(row.userId, structuredClone(row));
      return Promise.resolve(structuredClone(row));
    },
    withReminder: (_tx: unknown, after: string | null, limit: number) =>
      Promise.resolve(
        [...this.rows.values()]
          .filter(
            (row) => row.workoutReminder && row.reminderTime && (!after || row.userId > after),
          )
          .sort((a, b) => a.userId.localeCompare(b.userId))
          .slice(0, limit)
          .map((row) => ({
            ...structuredClone(row),
            user: { timezone: this.timezones.get(row.userId) ?? 'America/Sao_Paulo' },
          })),
      ),
    markReminderSent: (_tx: unknown, userId: string, localDate: Date) => {
      const row = this.rows.get(userId);
      if (!row || (row.reminderSentOn && row.reminderSentOn >= localDate))
        return Promise.resolve(false);
      row.reminderSentOn = localDate;
      return Promise.resolve(true);
    },
  } as unknown as NotificationPreferencesRepository;

  private copy(row: NotificationPreference | undefined) {
    return row ? structuredClone(row) : null;
  }
}
