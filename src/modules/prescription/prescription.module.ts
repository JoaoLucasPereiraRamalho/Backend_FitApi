import { Module } from '@nestjs/common';
import { LibraryModule } from '../library/index.js';
import { LinkingModule } from '../linking/index.js';
import { MesocyclesController } from './api/mesocycles.controller.js';
import { ActivateMesocycleUseCase } from './application/activate-mesocycle.use-case.js';
import { ArchiveMesocycleUseCase } from './application/archive-mesocycle.use-case.js';
import { CloneMesocycleUseCase } from './application/clone-mesocycle.use-case.js';
import { CreateMesocycleUseCase } from './application/create-mesocycle.use-case.js';
import { ExerciseUsageQuery } from './application/exercise-usage.query.js';
import { DeleteMesocycleUseCase } from './application/delete-mesocycle.use-case.js';
import { GetMesocycleQuery } from './application/get-mesocycle.query.js';
import { ListMesocyclesQuery } from './application/list-mesocycles.query.js';
import { ListVersionsQuery } from './application/list-versions.query.js';
import { MesocycleAccess } from './application/mesocycle-access.js';
import { MesocycleViews } from './application/mesocycle-view.js';
import { MESOCYCLE_REPOSITORY } from './application/ports/mesocycle.repository.js';
import { UpdateMesocycleUseCase } from './application/update-mesocycle.use-case.js';
import { PrismaMesocycleRepository } from './infrastructure/prisma-mesocycle.repository.js';

@Module({
  imports: [LinkingModule, LibraryModule],
  controllers: [MesocyclesController],
  providers: [
    { provide: MESOCYCLE_REPOSITORY, useClass: PrismaMesocycleRepository },
    MesocycleAccess,
    MesocycleViews,
    CreateMesocycleUseCase,
    UpdateMesocycleUseCase,
    DeleteMesocycleUseCase,
    GetMesocycleQuery,
    ListMesocyclesQuery,
    ActivateMesocycleUseCase,
    ArchiveMesocycleUseCase,
    ExerciseUsageQuery,
    CloneMesocycleUseCase,
    ListVersionsQuery,
  ],
  exports: [ExerciseUsageQuery],
})
export class PrescriptionModule {}
