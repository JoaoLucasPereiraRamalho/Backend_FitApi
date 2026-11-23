import { Module } from '@nestjs/common';
import { GamificationPersonalData } from './infrastructure/prisma-personal-data.reader.js';
import { StudentGamificationController } from './api/student-gamification.controller.js';
import { TrainerGamificationController } from './api/trainer-gamification.controller.js';
import { GamificationQueries } from './application/gamification.queries.js';
import { IdentityModule } from '../identity/index.js';
import { ExecutionModule } from '../execution/index.js';
import { GAMIFICATION_REPOSITORY } from './application/ports/gamification.repository.js';
import { SESSION_FACTS_SOURCE } from './application/ports/session-facts.port.js';
import { RecalculateStudentGamificationUseCase } from './application/recalculate-student-gamification.use-case.js';
import { RecordTrainingDayUseCase } from './application/record-training-day.use-case.js';
import { GamificationSessionHook } from './application/session-finished.hook.js';
import { ExecutionSessionFacts } from './infrastructure/execution-session-facts.js';
import { PrismaGamificationRepository } from './infrastructure/prisma-gamification.repository.js';
import { BackfillGamificationUseCase } from './application/backfill-gamification.use-case.js';
import { CloseWeeksUseCase } from './application/close-weeks.use-case.js';
import { DetectStreaksAtRiskUseCase } from './application/detect-streaks-at-risk.use-case.js';
import { StreakAtRiskJob } from './streak-at-risk.job.js';
import { LateSyncRecalcJob } from './late-sync-recalc.job.js';
import { WeeklyCloseJob } from './weekly-close.job.js';
import { GamificationBackfillJob } from './gamification-backfill.job.js';
import { GamificationRecalculateJob } from './gamification-recalculate.job.js';

/** Dias válidos, semanas, sequência e badges (RN06 a RN12). Só o servidor decide (RNF06). */
@Module({
  imports: [IdentityModule, ExecutionModule],
  controllers: [StudentGamificationController, TrainerGamificationController],
  providers: [
    GamificationPersonalData,
    { provide: GAMIFICATION_REPOSITORY, useClass: PrismaGamificationRepository },
    { provide: SESSION_FACTS_SOURCE, useClass: ExecutionSessionFacts },
    RecordTrainingDayUseCase,
    RecalculateStudentGamificationUseCase,
    GamificationSessionHook,
    GamificationRecalculateJob,
    BackfillGamificationUseCase,
    GamificationBackfillJob,
    CloseWeeksUseCase,
    WeeklyCloseJob,
    DetectStreaksAtRiskUseCase,
    StreakAtRiskJob,
    LateSyncRecalcJob,
    GamificationQueries,
  ],
  exports: [
    GamificationPersonalData,
    GamificationRecalculateJob,
    GamificationBackfillJob,
    WeeklyCloseJob,
    StreakAtRiskJob,
    LateSyncRecalcJob,
    GamificationSessionHook,
    GamificationQueries,
  ],
})
export class GamificationModule {}
