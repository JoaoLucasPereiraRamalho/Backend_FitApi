// API pública do módulo library: só o que outros módulos (e a composição) podem usar.
export { ExerciseQueries, type ExerciseCard } from './exercise.queries.js';
export { LibraryModule } from './library.module.js';
export {
  EXERCISE_USAGE,
  STUDENT_TRAINER_LOOKUP,
  type ActiveExerciseUsage,
  type ExerciseUsage,
  type StudentTrainerLookup,
} from './library.ports.js';
export { LibraryPersonalData } from './library-personal-data.js';
