// API pública do módulo identity: só o que outros módulos podem usar.
export { IdentityModule } from './identity.module.js';
export { HealthDataConsents } from './health-data-consents.js';
export {
  IdentityQueries,
  type ExecutionSettings,
  type GamificationSettings,
  type OneRmSettings,
  type StudentCard,
  type StudentStatusSettings,
  type TrainerCard,
  type UserSummary,
  type VideoSettings,
} from './identity.queries.js';
export type { CreatedUser, RegisterStudentCommand } from './identity.service.js';
export { StudentAccounts } from './student-accounts.js';
export type { NotificationPreferences } from './notification-preferences.js';
export { DataExportJob, exportOnRequest } from './data-export.job.js';
export {
  DATA_EXPORT_REQUESTED,
  PERSONAL_DATA_SOURCES,
  type PersonalDataSource,
} from './personal-data.js';
export { AccountDeletionJob } from './account-deletion.job.js';
export { RetentionCleanupJob } from './retention-cleanup.job.js';
export { AppVersionGuard } from './app-version.guard.js';
export { PROFILE_CONTEXT, type ProfileContext } from './profile-context.js';
