import { Global, Module } from '@nestjs/common';
import { LinkingModule, LinkingQueries } from './modules/linking/index.js';
import {
  EXERCISE_USAGE,
  STUDENT_TRAINER_LOOKUP,
  type ExerciseUsage,
  type StudentTrainerLookup,
} from './modules/library/index.js';

/**
 * Liga as portas entre módulos (ESTRUTURA.md, seção 5): quem está abaixo na hierarquia define a
 * porta e quem está acima a implementa. Global para que o módulo dono da porta a receba sem
 * importar o módulo de cima.
 */
@Global()
@Module({
  imports: [LinkingModule],
  providers: [
    {
      provide: STUDENT_TRAINER_LOOKUP,
      inject: [LinkingQueries],
      useFactory: (linking: LinkingQueries): StudentTrainerLookup => ({
        activeTrainerOf: (studentId) => linking.activeTrainerOf(studentId),
      }),
    },
    {
      // A prescrição (Sprint 4) implementa esta porta; até lá nenhuma ficha usa exercício.
      provide: EXERCISE_USAGE,
      useValue: { activeUsages: () => Promise.resolve([]) } satisfies ExerciseUsage,
    },
  ],
  exports: [STUDENT_TRAINER_LOOKUP, EXERCISE_USAGE],
})
export class AppPortsModule {}
