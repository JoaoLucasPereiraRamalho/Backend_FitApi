import { Module } from '@nestjs/common';
import { AccountDeletionController } from './account-deletion.controller.js';
import { AccountDeletionJob } from './account-deletion.job.js';
import { AccountDeletionService } from './account-deletion.service.js';
import { AccountService } from './account.service.js';
import { AppVersionGuard } from './app-version.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { ConfigController } from './config.controller.js';
import { ConsentsController } from './consents.controller.js';
import { ConsentsRepository } from './consents.repository.js';
import { ConsentsService } from './consents.service.js';
import { DataExportController } from './data-export.controller.js';
import { DataExportJob } from './data-export.job.js';
import { DataExportService } from './data-export.service.js';
import { DataExportsRepository } from './data-exports.repository.js';
import { IdentityPersonalData } from './identity-personal-data.js';
import { RetentionCleanupJob } from './retention-cleanup.job.js';
import { DevicesController } from './devices.controller.js';
import { DevicesRepository } from './devices.repository.js';
import { DevicesService } from './devices.service.js';
import { NotificationPreferencesRepository } from './notification-preferences.repository.js';
import { PreferencesController } from './preferences.controller.js';
import { ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';
import { PreferencesService } from './preferences.service.js';
import { HealthDataConsents } from './health-data-consents.js';
import { IdentityQueries } from './identity.queries.js';
import { StudentAccounts } from './student-accounts.js';
import { StudentProfilesRepository } from './student-profiles.repository.js';
import { IdentityService } from './identity.service.js';
import { LoginSessionsRepository } from './login-sessions.repository.js';
import { PasswordHasher } from './password-hasher.js';
import { PublicConfigService } from './public-config.service.js';
import { SystemSettingsRepository } from './system-settings.repository.js';
import { AccessTokens } from './access-tokens.js';
import { ACCESS_TOKEN_VERIFIER } from '../../shared-kernel/auth/index.js';
import { RefreshTokensRepository } from './refresh-tokens.repository.js';
import { SessionsService } from './sessions.service.js';
import { TOKEN_ISSUER } from './token-issuer.js';
import { TrainerProfilesRepository } from './trainer-profiles.repository.js';
import { UserTokensRepository } from './user-tokens.repository.js';
import { UsersRepository } from './users.repository.js';

@Module({
  controllers: [
    AccountDeletionController,
    AuthController,
    ConfigController,
    ConsentsController,
    DataExportController,
    DevicesController,
    PreferencesController,
    ProfileController,
  ],
  providers: [
    IdentityService,
    IdentityQueries,
    StudentAccounts,
    HealthDataConsents,
    StudentProfilesRepository,
    AuthService,
    AccountService,
    PublicConfigService,
    UserTokensRepository,
    LoginSessionsRepository,
    AccessTokens,
    { provide: ACCESS_TOKEN_VERIFIER, useExisting: AccessTokens },
    SessionsService,
    RefreshTokensRepository,
    { provide: TOKEN_ISSUER, useExisting: SessionsService },
    UsersRepository,
    TrainerProfilesRepository,
    ConsentsRepository,
    ConsentsService,
    DataExportsRepository,
    DataExportService,
    DataExportJob,
    IdentityPersonalData,
    AccountDeletionService,
    AccountDeletionJob,
    RetentionCleanupJob,
    AppVersionGuard,
    SystemSettingsRepository,
    DevicesRepository,
    DevicesService,
    NotificationPreferencesRepository,
    PreferencesService,
    ProfileService,
    // Fábrica porque o construtor recebe os parâmetros do Argon2id, que não vêm do contêiner.
    { provide: PasswordHasher, useFactory: () => new PasswordHasher() },
  ],
  // A guarda global (app.module) valida o access token por esta porta.
  exports: [
    ACCESS_TOKEN_VERIFIER,
    AppVersionGuard,
    IdentityQueries,
    StudentAccounts,
    HealthDataConsents,
    DataExportJob,
    AccountDeletionJob,
    RetentionCleanupJob,
  ],
})
export class IdentityModule {}
