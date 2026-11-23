import { Global, Module } from '@nestjs/common';
import {
  PULL_SOURCES,
  SESSION_FINISHED_HOOK,
  type PullSources,
} from './modules/execution/index.js';
import {
  GamificationModule,
  GamificationQueries,
  GamificationSessionHook,
  TRAINER_ROSTER,
  type TrainerRoster,
} from './modules/gamification/index.js';
import { NotificationsModule, Notifier } from './modules/notifications/index.js';
import { PARTICIPANT_DIRECTORY, type ParticipantDirectory } from './modules/messaging/index.js';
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
  imports: [
    IdentityModule,
    LinkingModule,
    PrescriptionModule,
    NotificationsModule,
    GamificationModule,
  ],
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
    // execution chama, gamification decide (RN06 a RN10), na transação da finalização.
    { provide: SESSION_FINISHED_HOOK, useExisting: GamificationSessionHook },
    {
      // O pull do app junta vínculo (linking) e notificações sem execution importar esses módulos.
      provide: PULL_SOURCES,
      inject: [LinkingQueries, Notifier, GamificationQueries],
      useFactory: (
        linking: LinkingQueries,
        notifier: Notifier,
        gamification: GamificationQueries,
      ): PullSources => ({
        activeTrainerOf: (studentId) => linking.activeTrainerOf(studentId),
        unreadNotifications: (studentId) => notifier.unreadCountOf(studentId),
        gamificationOf: (studentId) => gamification.summaryOf(studentId),
      }),
    },
    {
      // Nome e papel de quem conversa, sem messaging importar identity.
      provide: PARTICIPANT_DIRECTORY,
      inject: [IdentityQueries],
      useFactory: (identity: IdentityQueries): ParticipantDirectory => ({
        summariesOf: async (ids) => {
          const people = await identity.getUserSummaries(ids);
          return new Map(
            [...people].map(([id, person]) => [id, { id, name: person.name, role: person.role }]),
          );
        },
      }),
    },
    {
      // A gamificação lê a carteira e confere a posse sem importar linking (matriz da ESTRUTURA).
      provide: TRAINER_ROSTER,
      inject: [LinkingQueries, IdentityQueries],
      useFactory: (linking: LinkingQueries, identity: IdentityQueries): TrainerRoster => ({
        assertTrainerOwnsStudent: (trainerId, studentId) =>
          linking.assertTrainerOwnsStudent(trainerId, studentId),
        activeStudentsOf: async (trainerId) => {
          const links = await linking.activeStudentsOf(trainerId);
          const names = await identity.getUserSummaries(links.map((link) => link.studentId));
          return links.map((link) => ({
            id: link.studentId,
            name: names.get(link.studentId)?.name ?? 'Aluno',
          }));
        },
      }),
    },
  ],
  exports: [
    STUDENT_TRAINER_LOOKUP,
    EXERCISE_USAGE,
    STUDENT_CALENDAR,
    SESSION_FINISHED_HOOK,
    PULL_SOURCES,
    TRAINER_ROSTER,
    PARTICIPANT_DIRECTORY,
  ],
})
export class AppPortsModule {}
