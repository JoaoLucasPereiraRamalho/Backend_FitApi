import { Module } from '@nestjs/common';
import { MessagingPersonalData } from './messaging-personal-data.js';
import { LinkingModule } from '../linking/index.js';
import { MessagesRepository } from './messages.repository.js';
import { MessagingController } from './messaging.controller.js';
import { MessagingService } from './messaging.service.js';

/** Chat treinador ↔ aluno (nível A). Depende de linking (uma conversa por vínculo). */
@Module({
  imports: [LinkingModule],
  controllers: [MessagingController],
  providers: [MessagingPersonalData, MessagesRepository, MessagingService],
  exports: [MessagingPersonalData, MessagingService],
})
export class MessagingModule {}
