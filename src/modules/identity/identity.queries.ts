import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { UnitOfWork } from '../../platform/database/index.js';
import { PublicConfigService } from './public-config.service.js';
import {
  MissingSystemSettingError,
  SystemSettingsRepository,
} from './system-settings.repository.js';
import { UsersRepository, type StudentCard, type TrainerCard } from './users.repository.js';
import { DevicesRepository } from './devices.repository.js';
import type { NotificationPreferences } from './notification-preferences.js';
import { PreferencesService } from './preferences.service.js';
import { NotificationPreferencesRepository } from './notification-preferences.repository.js';

export type { StudentCard, TrainerCard } from './users.repository.js';

/** Parâmetros do status provisório do aluno (system_settings). */
export interface StudentStatusSettings {
  studentActiveMaxDays: number;
  studentInactiveAfterDays: number;
  highRpeAlertDays: number;
  endedLinksVisibleDays: number;
}

const studentStatusSettingsSchema = z.object({
  studentActiveMaxDays: z.number().int().positive(),
  studentInactiveAfterDays: z.number().int().positive(),
  highRpeAlertDays: z.number().int().positive(),
  endedLinksVisibleDays: z.number().int().positive(),
});

/** Parâmetros da execução do treino (system_settings). */
export interface ExecutionSettings {
  sessionEditWindowHours: number;
  sessionAutoCloseInactivityHours: number;
}

const executionSettingsSchema = z.object({
  sessionEditWindowHours: z.number().int().positive(),
  sessionAutoCloseInactivityHours: z.number().int().positive(),
});

/** Limites dos vídeos de técnica (system_settings). */
export interface VideoSettings {
  videoMaxDurationSeconds: number;
  videoMaxBytes: number;
  videoDailyLimit: number;
  videoUploadExpiresHours: number;
}

const videoSettingsSchema = z.object({
  videoMaxDurationSeconds: z.number().int().positive(),
  videoMaxBytes: z.number().int().positive(),
  videoDailyLimit: z.number().int().positive(),
  videoUploadExpiresHours: z.number().int().positive(),
});

/** RN03: base mínima e teto de repetições do 1RM estimado (system_settings). */
export interface OneRmSettings {
  oneRmMinExecutions: number;
  oneRmWindowDays: number;
  oneRmMaxReps: number;
}

const oneRmSettingsSchema = z.object({
  oneRmMinExecutions: z.number().int().positive(),
  oneRmWindowDays: z.number().int().positive(),
  oneRmMaxReps: z.number().int().positive(),
});

/** Parâmetros da gamificação (RN06 a RN08 e sincronização tardia, system_settings). */
export interface GamificationSettings {
  weeklyGoalDays: number;
  validDayMinCompletedSetsPercent: number;
  validDayMinDurationMinutes: number;
  lateSyncWindowDays: number;
  streakAtRiskHour: number;
  quietHoursStartHour: number;
  quietHoursEndHour: number;
}

const hour = z.number().int().min(0).max(23);

const gamificationSettingsSchema = z.object({
  weeklyGoalDays: z.number().int().min(1).max(7),
  validDayMinCompletedSetsPercent: z.number().int().min(0).max(100),
  validDayMinDurationMinutes: z.number().int().nonnegative(),
  lateSyncWindowDays: z.number().int().nonnegative(),
  streakAtRiskHour: hour,
  quietHoursStartHour: hour,
  quietHoursEndHour: hour,
});

const notificationRetentionSchema = z.object({
  retentionReadNotificationsDays: z.number().int().positive(),
});
export type NotificationRetentionSettings = z.infer<typeof notificationRetentionSchema>;

/** Quem fez algo, para exibição (auditoria, autor da versão). */
export interface UserSummary {
  id: string;
  name: string;
  role: 'TRAINER' | 'STUDENT';
}

/** Consultas de identity para outros módulos (API pública, via index.ts). */
@Injectable()
export class IdentityQueries {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly users: UsersRepository,
    private readonly config: PublicConfigService,
    private readonly settings: SystemSettingsRepository,
    private readonly devices: DevicesRepository,
    private readonly preferences: PreferencesService,
    private readonly reminders: NotificationPreferencesRepository,
  ) {}

  /** Para quem e como mandar push: fuso, preferências e tokens dos aparelhos do usuário. */
  async pushTargetOf(
    userId: string,
  ): Promise<{ timezone: string; preferences: NotificationPreferences; tokens: string[] } | null> {
    const user = await this.uow.run((tx) => this.users.findById(tx, userId));
    if (!user || user.deletedAt) return null;
    const [preferences, devices] = await Promise.all([
      this.preferences.preferencesOf([userId]),
      this.uow.run((tx) => this.devices.findForUsers(tx, [userId])),
    ]);
    return {
      timezone: user.timezone,
      preferences: preferences.get(userId)!,
      tokens: devices.map((device) => device.pushToken),
    };
  }

  /** Alunos com lembrete de treino ligado, em ordem de id (job workout-reminder). */
  async reminderCandidates(
    after: string | null,
    limit: number,
  ): Promise<{ userId: string; timezone: string; time: string; weekdays: string[] }[]> {
    const rows = await this.uow.run((tx) => this.reminders.withReminder(tx, after, limit));
    return rows.flatMap((row) =>
      row.reminderTime
        ? [
            {
              userId: row.userId,
              timezone: row.user.timezone,
              time: row.reminderTime,
              weekdays: row.reminderWeekdays,
            },
          ]
        : [],
    );
  }

  /** Marca o lembrete do dia local; false se já tinha saído hoje (no máximo um por dia). */
  markReminderSent(userId: string, localDate: string): Promise<boolean> {
    return this.uow.run((tx) =>
      this.reminders.markReminderSent(tx, userId, new Date(`${localDate}T00:00:00Z`)),
    );
  }

  /** Tokens que o provedor de push recusou: o aparelho para de receber até registrar de novo. */
  removePushTokens(tokens: string[]): Promise<number> {
    if (tokens.length === 0) return Promise.resolve(0);
    return this.uow.run((tx) => this.devices.deleteTokens(tx, tokens));
  }

  /** Preferências de vários usuários, com os padrões aplicados. */
  notificationPreferencesOf(userIds: string[]): Promise<Map<string, NotificationPreferences>> {
    return this.preferences.preferencesOf(userIds);
  }

  /** Treinador ativo (não excluído) com perfil, ou null. */
  getTrainerCard(userId: string): Promise<TrainerCard | null> {
    return this.uow.run((tx) => this.users.findTrainerCard(tx, userId));
  }

  /** Validade do convite em dias (system_settings), para o linking calcular o vencimento. */
  async getInviteExpiresInDays(): Promise<number> {
    return (await this.config.get()).inviteExpiresInDays;
  }

  /** Nome e papel por id; conta excluída (LGPD) aparece como "Usuário removido". */
  async getUserSummaries(ids: string[]): Promise<Map<string, UserSummary>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const rows = await this.uow.run((tx) => this.users.findSummaries(tx, unique));
    return new Map(
      rows.map((row) => [
        row.id,
        { id: row.id, name: row.deletedAt ? 'Usuário removido' : row.name, role: row.role },
      ]),
    );
  }

  /** Perfil e último acesso dos alunos, por id; aluno excluído não aparece. */
  async getStudentCards(ids: string[]): Promise<Map<string, StudentCard>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const cards = await this.uow.run((tx) => this.users.findStudentCards(tx, unique));
    return new Map(cards.map((card) => [card.id, card]));
  }

  getStudentStatusSettings(): Promise<StudentStatusSettings> {
    return this.readSettings(studentStatusSettingsSchema);
  }

  getExecutionSettings(): Promise<ExecutionSettings> {
    return this.readSettings(executionSettingsSchema);
  }

  getOneRmSettings(): Promise<OneRmSettings> {
    return this.readSettings(oneRmSettingsSchema);
  }

  getGamificationSettings(): Promise<GamificationSettings> {
    return this.readSettings(gamificationSettingsSchema);
  }

  getVideoSettings(): Promise<VideoSettings> {
    return this.readSettings(videoSettingsSchema);
  }

  getNotificationRetentionSettings(): Promise<NotificationRetentionSettings> {
    return this.readSettings(notificationRetentionSchema);
  }

  private async readSettings<S extends z.ZodObject>(schema: S): Promise<z.infer<S>> {
    const keys = Object.keys(schema.shape);
    const values = await this.uow.run((tx) => this.settings.getValues(tx, keys));
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      throw new MissingSystemSettingError(
        parsed.error.issues[0]?.path.join('.') ?? keys.join(', '),
      );
    }
    return parsed.data;
  }
}
