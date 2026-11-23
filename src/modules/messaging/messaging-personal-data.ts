import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/database/index.js';

/** Só as mensagens que o titular escreveu; as do outro lado são dados de quem as escreveu. */
@Injectable()
export class MessagingPersonalData {
  readonly section = 'mensagens';

  constructor(private readonly prisma: PrismaService) {}

  collect(user: { id: string }): Promise<unknown> {
    return this.prisma.message.findMany({
      where: { senderId: user.id },
      orderBy: { sentAt: 'asc' },
      select: { conversationId: true, text: true, attachmentFileId: true, sentAt: true },
    });
  }

  /** O texto e o anexo das mensagens do titular saem; as do outro lado ficam com ele. */
  async erase(user: { id: string }): Promise<void> {
    await this.prisma.message.updateMany({
      where: { senderId: user.id },
      data: { text: 'Mensagem removida: a conta foi excluída.', attachmentFileId: null },
    });
  }
}
