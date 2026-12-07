import { Global, Module } from '@nestjs/common';
import { ExecutionModule, ExecutionPersonalData } from './modules/execution/index.js';
import { FeedbackModule, FeedbackPersonalData } from './modules/feedback/index.js';
import { FilesModule, FilesPersonalData } from './modules/files/index.js';
import { VideosModule, VideosPersonalData } from './modules/videos/index.js';
import { GamificationModule, GamificationPersonalData } from './modules/gamification/index.js';
import { PERSONAL_DATA_SOURCES, type PersonalDataSource } from './modules/identity/index.js';
import { LibraryModule, LibraryPersonalData } from './modules/library/index.js';
import { LinkingModule, LinkingPersonalData } from './modules/linking/index.js';
import { MessagingModule, MessagingPersonalData } from './modules/messaging/index.js';
import { NotificationsModule, NotificationsPersonalData } from './modules/notifications/index.js';
import { PrescriptionModule, PrescriptionPersonalData } from './modules/prescription/index.js';
import { StudentsModule, StudentsPersonalData } from './modules/students/index.js';

/**
 * As seções da exportação de dados (LGPD), uma por módulo, na ordem em que aparecem no arquivo.
 * Só o worker monta o arquivo, então só ele importa este módulo.
 */
@Global()
@Module({
  imports: [
    LinkingModule,
    StudentsModule,
    PrescriptionModule,
    ExecutionModule,
    GamificationModule,
    MessagingModule,
    NotificationsModule,
    FilesModule,
    LibraryModule,
    FeedbackModule,
    VideosModule,
  ],
  providers: [
    {
      provide: PERSONAL_DATA_SOURCES,
      inject: [
        LinkingPersonalData,
        StudentsPersonalData,
        PrescriptionPersonalData,
        ExecutionPersonalData,
        GamificationPersonalData,
        MessagingPersonalData,
        NotificationsPersonalData,
        FilesPersonalData,
        LibraryPersonalData,
        FeedbackPersonalData,
        VideosPersonalData,
      ],
      useFactory: (...sources: PersonalDataSource[]) => sources,
    },
  ],
  exports: [PERSONAL_DATA_SOURCES],
})
export class PersonalDataPortsModule {}
