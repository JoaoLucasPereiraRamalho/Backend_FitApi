import { Module } from '@nestjs/common';
import { AccountService } from './account.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { ConfigController } from './config.controller.js';
import { ConsentsRepository } from './consents.repository.js';
import { IdentityService } from './identity.service.js';
import { LoginSessionsRepository } from './login-sessions.repository.js';
import { PasswordHasher } from './password-hasher.js';
import { PublicConfigService } from './public-config.service.js';
import { SystemSettingsRepository } from './system-settings.repository.js';
import { ProvisionalTokenIssuer, TOKEN_ISSUER } from './token-issuer.js';
import { TrainerProfilesRepository } from './trainer-profiles.repository.js';
import { UserTokensRepository } from './user-tokens.repository.js';
import { UsersRepository } from './users.repository.js';

@Module({
  controllers: [AuthController, ConfigController],
  providers: [
    IdentityService,
    AuthService,
    AccountService,
    PublicConfigService,
    UserTokensRepository,
    LoginSessionsRepository,
    // TODO(FT-10): trocar pela emissão real de JWT e refresh token.
    { provide: TOKEN_ISSUER, useClass: ProvisionalTokenIssuer },
    UsersRepository,
    TrainerProfilesRepository,
    ConsentsRepository,
    SystemSettingsRepository,
    // Fábrica porque o construtor recebe os parâmetros do Argon2id, que não vêm do contêiner.
    { provide: PasswordHasher, useFactory: () => new PasswordHasher() },
  ],
})
export class IdentityModule {}
