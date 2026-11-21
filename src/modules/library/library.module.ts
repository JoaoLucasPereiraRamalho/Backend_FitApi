import { Module } from '@nestjs/common';
import { FilesModule } from '../files/index.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogRepository } from './catalog.repository.js';
import { CatalogService } from './catalog.service.js';
import { ExerciseAlternativesService } from './exercise-alternatives.service.js';
import { ExerciseAuthoringService } from './exercise-authoring.service.js';
import { ExercisesController } from './exercises.controller.js';
import { ExercisesRepository } from './exercises.repository.js';
import { ExercisesService } from './exercises.service.js';

/** As portas (library.ports.ts) chegam pelo AppPortsModule, global na composição do processo. */
@Module({
  imports: [FilesModule],
  controllers: [CatalogController, ExercisesController],
  providers: [
    CatalogRepository,
    CatalogService,
    ExercisesRepository,
    ExercisesService,
    ExerciseAuthoringService,
    ExerciseAlternativesService,
  ],
})
export class LibraryModule {}
