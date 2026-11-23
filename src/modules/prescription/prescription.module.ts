import { Module } from '@nestjs/common';
import { PrescriptionPersonalData } from './infrastructure/prisma-personal-data.reader.js';
import { LibraryModule } from '../library/index.js';
import { LinkingModule } from '../linking/index.js';
import { MesocyclesController } from './api/mesocycles.controller.js';
import { StudentWorkoutsController } from './api/student-workouts.controller.js';
import { TemplatesController } from './api/templates.controller.js';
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
import { CreateTemplateUseCase } from './application/create-template.use-case.js';
import { DeleteTemplateUseCase } from './application/delete-template.use-case.js';
import { InstantiateTemplateUseCase } from './application/instantiate-template.use-case.js';
import { TEMPLATE_REPOSITORY } from './application/ports/template.repository.js';
import { PrescribedSessionQuery } from './application/prescribed-session.query.js';
import { StudentWorkoutsQuery } from './application/student-workouts.query.js';
import { TemplateViews } from './application/template-view.js';
import { TemplateQueries } from './application/template.queries.js';
import { UpdateMesocycleUseCase } from './application/update-mesocycle.use-case.js';
import { PrismaMesocycleRepository } from './infrastructure/prisma-mesocycle.repository.js';
import { PrismaTemplateRepository } from './infrastructure/prisma-template.repository.js';

@Module({
  imports: [LinkingModule, LibraryModule],
  controllers: [MesocyclesController, TemplatesController, StudentWorkoutsController],
  providers: [
    PrescriptionPersonalData,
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
    { provide: TEMPLATE_REPOSITORY, useClass: PrismaTemplateRepository },
    TemplateViews,
    TemplateQueries,
    CreateTemplateUseCase,
    DeleteTemplateUseCase,
    InstantiateTemplateUseCase,
    StudentWorkoutsQuery,
    PrescribedSessionQuery,
  ],
  exports: [PrescriptionPersonalData, ExerciseUsageQuery, PrescribedSessionQuery],
})
export class PrescriptionModule {}
