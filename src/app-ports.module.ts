import { Global, Module } from '@nestjs/common';
import { LinkingModule, LinkingQueries } from './modules/linking/index.js';
import { STUDENT_TRAINER_LOOKUP, type StudentTrainerLookup } from './modules/library/index.js';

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
  ],
  exports: [STUDENT_TRAINER_LOOKUP],
})
export class AppPortsModule {}
