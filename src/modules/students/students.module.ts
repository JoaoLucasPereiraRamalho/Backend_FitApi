import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { AnamnesisController } from './anamnesis.controller.js';
import { AnamnesisRepository } from './anamnesis.repository.js';
import { AnamnesisService } from './anamnesis.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [AnamnesisController],
  providers: [AnamnesisRepository, AnamnesisService],
})
export class StudentsModule {}
