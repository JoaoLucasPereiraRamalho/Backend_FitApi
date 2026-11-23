import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  MissingSystemSettingError,
  SystemSettingsRepository,
} from './system-settings.repository.js';
import { NotificationPreferencesRepository } from './notification-preferences.repository.js';
import {
  defaultPreferences,
  toPreferences,
  type NotificationPreferences,
} from './notification-preferences.js';
import type { UpdatePreferencesInput } from './schemas/preferences.schema.js';

const quietSchema = z.object({
  quietHoursStartHour: z.number().int().min(0).max(23),
  quietHoursEndHour: z.number().int().min(0).max(23),
});

@Injectable()
export class PreferencesService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly preferences: NotificationPreferencesRepository,
    private readonly settings: SystemSettingsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(user: AuthenticatedUser): Promise<NotificationPreferences> {
    return (await this.preferencesOf([user.id])).get(user.id)!;
  }

  /** PATCH: aplica só os campos enviados sobre o que vale hoje (padrões inclusive). */
  async update(
    user: AuthenticatedUser,
    input: UpdatePreferencesInput,
  ): Promise<NotificationPreferences> {
    const defaults = await this.defaults();
    return this.uow.run(async (tx) => {
      const row = await this.preferences.find(tx, user.id);
      const current = row ? toPreferences(row) : defaults;
      const next: NotificationPreferences = {
        categories: { ...current.categories, ...input.categories },
        workoutReminder: { ...current.workoutReminder, ...input.workoutReminder },
        quietHours: input.quietHours === undefined ? current.quietHours : input.quietHours,
        messagePreview: input.messagePreview ?? current.messagePreview,
      };
      const saved = await this.preferences.save(tx, {
        userId: user.id,
        newWorkout: next.categories.newWorkout,
        messages: next.categories.messages,
        workoutReminder: next.categories.workoutReminder,
        streakAtRisk: next.categories.streakAtRisk,
        achievements: next.categories.achievements,
        reminderTime: next.workoutReminder.time,
        reminderWeekdays: next.workoutReminder.weekdays,
        quietHoursStart: next.quietHours?.start ?? null,
        quietHoursEnd: next.quietHours?.end ?? null,
        messagePreview: next.messagePreview,
        reminderSentOn: row?.reminderSentOn ?? null,
        updatedAt: this.clock.now(),
      });
      return toPreferences(saved);
    });
  }

  /** Preferências de vários usuários, com os padrões para quem nunca mudou nada. */
  async preferencesOf(userIds: string[]): Promise<Map<string, NotificationPreferences>> {
    const defaults = await this.defaults();
    const rows = userIds.length
      ? await this.uow.run((tx) => this.preferences.findMany(tx, userIds))
      : [];
    const byUser = new Map(rows.map((row) => [row.userId, toPreferences(row)]));
    return new Map(userIds.map((id) => [id, byUser.get(id) ?? structuredClone(defaults)]));
  }

  private async defaults(): Promise<NotificationPreferences> {
    const keys = Object.keys(quietSchema.shape);
    const values = await this.uow.run((tx) => this.settings.getValues(tx, keys));
    const parsed = quietSchema.safeParse(values);
    if (!parsed.success) {
      throw new MissingSystemSettingError(
        parsed.error.issues[0]?.path.join('.') ?? keys.join(', '),
      );
    }
    return defaultPreferences({
      startHour: parsed.data.quietHoursStartHour,
      endHour: parsed.data.quietHoursEndHour,
    });
  }
}
