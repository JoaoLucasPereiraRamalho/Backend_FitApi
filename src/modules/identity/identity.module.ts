import { Module } from '@nestjs/common';
import { IdentityService } from './identity.service.js';
import { PasswordHasher } from './password-hasher.js';
import { UsersRepository } from './users.repository.js';

@Module({
  providers: [
    IdentityService,
    UsersRepository,
    // Fábrica porque o construtor recebe os parâmetros do Argon2id, que não vêm do contêiner.
    { provide: PasswordHasher, useFactory: () => new PasswordHasher() },
  ],
})
export class IdentityModule {}
