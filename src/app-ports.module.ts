import { Global, Module } from '@nestjs/common';
import { IdentityModule, IdentityQueries } from './modules/identity/index.js';
import { LinkingModule, LinkingQueries } from './modules/linking/index.js';
import {
  EXERCISE_USAGE,
  STUDENT_TRAINER_LOOKUP,
  type ExerciseUsage,
  type StudentTrainerLookup,
} from './modules/library/index.js';
import {
  ExerciseUsageQuery,
  PrescriptionModule,
  STUDENT_CALENDAR,
  type StudentCalendar,
} from './modules/prescription/index.js';

/**
 * Liga as portas entre módulos (ESTRUTURA.md, seção 5): quem está abaixo na hierarquia define a
 * porta e quem está acima a implementa. Global para que o módulo dono da porta a receba sem
 * importar o módulo de cima.
 */
@Global()
@Module({
  imports: [IdentityModule, LinkingModule, PrescriptionModule],
  providers: [
    {
      provide: STUDENT_TRAINER_LOOKUP,
      inject: [LinkingQueries],
      useFactory: (linking: LinkingQueries): StudentTrainerLookup => ({
        activeTrainerOf: (studentId) => linking.activeTrainerOf(studentId),
      }),
    },
    {
      // Fichas ativas vêm da prescrição; o nome do aluno, de identity.
      provide: EXERCISE_USAGE,
      inject: [ExerciseUsageQuery, IdentityQueries],
      useFactory: (usage: ExerciseUsageQuery, identity: IdentityQueries): ExerciseUsage => ({
        activeUsages: async (exerciseId) => {
          const rows = await usage.execute(exerciseId);
          const names = await identity.getUserSummaries(rows.map((row) => row.studentId));
          return rows.map((row) => ({
            mesocycleId: row.mesocycleId,
            mesocycleName: row.mesocycleName,
            studentName: names.get(row.studentId)?.name ?? 'Aluno',
          }));
        },
      }),
    },
    {
      provide: STUDENT_CALENDAR,
      inject: [IdentityQueries],
      useFactory: (identity: IdentityQueries): StudentCalendar => ({
        timezoneOf: async (studentId) =>
          (await identity.getStudentCards([studentId])).get(studentId)?.timezone ??
          'America/Sao_Paulo',
      }),
    },
  ],
  exports: [STUDENT_TRAINER_LOOKUP, EXERCISE_USAGE, STUDENT_CALENDAR],
})
export class AppPortsModule {}
