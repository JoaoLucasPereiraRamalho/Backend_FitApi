import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { LibraryModule } from '../library/index.js';
import { PrescriptionModule } from '../prescription/index.js';
import { SyncController } from './api/sync.controller.js';
import { DeleteSessionUseCase } from './application/delete-session.use-case.js';
import { DeleteSetUseCase } from './application/delete-set.use-case.js';
import { FinishSessionUseCase } from './application/finish-session.use-case.js';
import { LogSetUseCase } from './application/log-set.use-case.js';
import { NoteExerciseUseCase } from './application/note-exercise.use-case.js';
import { MUTATION_HANDLERS, type MutationHandler } from './application/mutation.js';
import { EXECUTED_SESSION_REPOSITORY } from './application/ports/executed-session.repository.js';
import { SYNCED_MUTATION_REPOSITORY } from './application/ports/synced-mutation.repository.js';
import { PushMutationsUseCase } from './application/push-mutations.use-case.js';
import { SessionAccess } from './application/session-access.js';
import { SessionPlans } from './application/session-plans.js';
import { SkipExerciseUseCase } from './application/skip-exercise.use-case.js';
import { StartSessionUseCase } from './application/start-session.use-case.js';
import { SwapExerciseUseCase } from './application/swap-exercise.use-case.js';
import { PrismaExecutedSessionRepository } from './infrastructure/prisma-executed-session.repository.js';
import { PrismaSyncedMutationRepository } from './infrastructure/prisma-synced-mutation.repository.js';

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
  controllers: [SyncController],
  providers: [
    { provide: EXECUTED_SESSION_REPOSITORY, useClass: PrismaExecutedSessionRepository },
    { provide: SYNCED_MUTATION_REPOSITORY, useClass: PrismaSyncedMutationRepository },
    SessionPlans,
    SessionAccess,
    ...HANDLERS,
    {
      provide: MUTATION_HANDLERS,
      inject: HANDLERS,
      useFactory: (...handlers: MutationHandler[]) => handlers,
    },
    PushMutationsUseCase,
  ],
})
export class ExecutionModule {}
