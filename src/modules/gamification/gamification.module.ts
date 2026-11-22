import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { ExecutionModule } from '../execution/index.js';
import { GAMIFICATION_REPOSITORY } from './application/ports/gamification.repository.js';
import { PrismaGamificationRepository } from './infrastructure/prisma-gamification.repository.js';

/** Dias válidos, semanas, sequência e badges (RN06 a RN12). Só o servidor decide (RNF06). */
@Module({
  imports: [IdentityModule, ExecutionModule],
  providers: [{ provide: GAMIFICATION_REPOSITORY, useClass: PrismaGamificationRepository }],
})
export class GamificationModule {}
