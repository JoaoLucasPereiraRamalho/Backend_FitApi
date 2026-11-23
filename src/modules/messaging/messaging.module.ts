import { Module } from '@nestjs/common';
import { LinkingModule } from '../linking/index.js';
import { MessagesRepository } from './messages.repository.js';
import { MessagingController } from './messaging.controller.js';
import { MessagingService } from './messaging.service.js';

/** Chat treinador ↔ aluno (nível A). Depende de linking (uma conversa por vínculo). */
@Module({
  imports: [LinkingModule],
  controllers: [MessagingController],
  providers: [MessagesRepository, MessagingService],
  exports: [MessagingService],
})
export class MessagingModule {}
