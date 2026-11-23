import { Module } from '@nestjs/common';
import { ExecutionPersonalData } from './infrastructure/prisma-personal-data.reader.js';
import { IdentityModule } from '../identity/index.js';
import { LibraryModule } from '../library/index.js';
import { PrescriptionModule } from '../prescription/index.js';
import { StudentSessionsController } from './api/student-sessions.controller.js';
import { SyncController } from './api/sync.controller.js';
import { AutoCloseSessionsUseCase } from './application/auto-close-sessions.use-case.js';
import { DeleteSessionUseCase } from './application/delete-session.use-case.js';
import { DeleteSetUseCase } from './application/delete-set.use-case.js';
import { FinishSessionUseCase } from './application/finish-session.use-case.js';
import { GetTodayWorkoutQuery } from './application/get-today-workout.query.js';
import { LogSetUseCase } from './application/log-set.use-case.js';
import { NoteExerciseUseCase } from './application/note-exercise.use-case.js';
import { MUTATION_HANDLERS, type MutationHandler } from './application/mutation.js';
import { EXECUTED_SESSION_REPOSITORY } from './application/ports/executed-session.repository.js';
import { SYNCED_MUTATION_REPOSITORY } from './application/ports/synced-mutation.repository.js';
import { PushMutationsUseCase } from './application/push-mutations.use-case.js';
import { SESSION_HISTORY_REPOSITORY } from './application/ports/session-history.repository.js';
import { SESSION_FACTS_READER } from './application/ports/session-facts.reader.js';
import { SessionFactsQuery } from './application/session-facts.query.js';
import { SessionAccess } from './application/session-access.js';
import { SessionHistoryQuery } from './application/session-history.query.js';
import { SessionPlans } from './application/session-plans.js';
import { SyncPullQuery } from './application/sync-pull.query.js';
import { WorkoutActivityQuery } from './application/workout-activity.query.js';
import { SkipExerciseUseCase } from './application/skip-exercise.use-case.js';
import { StartSessionUseCase } from './application/start-session.use-case.js';
import { SwapExerciseUseCase } from './application/swap-exercise.use-case.js';
import { PrismaExecutedSessionRepository } from './infrastructure/prisma-executed-session.repository.js';
import { PrismaSessionHistoryRepository } from './infrastructure/prisma-session-history.repository.js';
import { PrismaSessionFactsReader } from './infrastructure/prisma-session-facts.reader.js';
import { PrismaSyncedMutationRepository } from './infrastructure/prisma-synced-mutation.repository.js';
import { SessionAutoCloseJob } from './session-auto-close.job.js';

const HANDLERS = [
  StartSessionUseCase,
  LogSetUseCase,
  DeleteSetUseCase,
  NoteExerciseUseCase,
  SkipExerciseUseCase,
  SwapExerciseUseCase,
  FinishSessionUseCase,
  DeleteSessionUseCase,
];

@Module({
  imports: [IdentityModule, LibraryModule, PrescriptionModule],
  controllers: [SyncController, StudentSessionsController],
  providers: [
    ExecutionPersonalData,
    { provide: EXECUTED_SESSION_REPOSITORY, useClass: PrismaExecutedSessionRepository },
    { provide: SYNCED_MUTATION_REPOSITORY, useClass: PrismaSyncedMutationRepository },
    { provide: SESSION_HISTORY_REPOSITORY, useClass: PrismaSessionHistoryRepository },
    { provide: SESSION_FACTS_READER, useClass: PrismaSessionFactsReader },
    SessionFactsQuery,
    SessionPlans,
    SessionAccess,
    ...HANDLERS,
    {
      provide: MUTATION_HANDLERS,
      inject: HANDLERS,
      useFactory: (...handlers: MutationHandler[]) => handlers,
    },
    PushMutationsUseCase,
    GetTodayWorkoutQuery,
    SessionHistoryQuery,
    SyncPullQuery,
    WorkoutActivityQuery,
    AutoCloseSessionsUseCase,
    SessionAutoCloseJob,
  ],
  exports: [ExecutionPersonalData, SessionAutoCloseJob, WorkoutActivityQuery, SessionFactsQuery],
})
export class ExecutionModule {}
