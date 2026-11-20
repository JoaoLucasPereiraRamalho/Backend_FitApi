import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { ConsentsRepository } from './consents.repository.js';
import { IdentityService } from './identity.service.js';
import { PasswordHasher } from './password-hasher.js';
import { SystemSettingsRepository } from './system-settings.repository.js';
import { TrainerProfilesRepository } from './trainer-profiles.repository.js';
import { UsersRepository } from './users.repository.js';

@Module({
  controllers: [AuthController],
  providers: [
    IdentityService,
    UsersRepository,
    TrainerProfilesRepository,
    ConsentsRepository,
    SystemSettingsRepository,
    // Fábrica porque o construtor recebe os parâmetros do Argon2id, que não vêm do contêiner.
    { provide: PasswordHasher, useFactory: () => new PasswordHasher() },
  ],
})
export class IdentityModule {}
