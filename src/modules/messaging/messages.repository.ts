import { Injectable } from '@nestjs/common';
import type { Conversation, Message } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

export interface ConversationRow extends Conversation {
  lastMessage: Message | null;
  unreadCount: number;
}

@Injectable()
export class MessagesRepository {
  /** Uma conversa por vínculo: criar de novo não muda nada. */
  async ensureConversation(
    tx: TransactionContext,
    conversation: Conversation,
  ): Promise<Conversation> {
    await tx.conversation.createMany({ data: [conversation], skipDuplicates: true });
    return (await tx.conversation.findUnique({ where: { linkId: conversation.linkId } }))!;
  }

  findConversation(tx: TransactionContext, id: string): Promise<Conversation | null> {
    return tx.conversation.findUnique({ where: { id } });
  }

  /** Conversas do usuário, com a última mensagem e quantas o outro lado mandou sem ele ler. */
  async conversationsOf(tx: TransactionContext, userId: string): Promise<ConversationRow[]> {
    const rows = await tx.conversation.findMany({
      where: { OR: [{ trainerId: userId }, { studentId: userId }] },
      include: {
        messages: { orderBy: [{ sentAt: 'desc' }, { id: 'desc' }], take: 1 },
        _count: { select: { messages: { where: { readAt: null, senderId: { not: userId } } } } },
      },
      orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
    });
    return rows.map(({ messages, _count, ...conversation }) => ({
      ...conversation,
      lastMessage: messages[0] ?? null,
      unreadCount: _count.messages,
    }));
  }

  /** Mais recentes primeiro; lê `limit + 1` para saber se há próxima página. */
  messages(
    tx: TransactionContext,
    conversationId: string,
    options: { after?: { sentAt: Date; id: string }; limit: number },
  ): Promise<Message[]> {
    const { after, limit } = options;
    return tx.message.findMany({
      where: {
        conversationId,
        ...(after && {
          OR: [{ sentAt: { lt: after.sentAt } }, { sentAt: after.sentAt, id: { lt: after.id } }],
        }),
      },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
  }

  findMessage(tx: TransactionContext, id: string): Promise<Message | null> {
    return tx.message.findUnique({ where: { id } });
  }

  async insertMessage(tx: TransactionContext, message: Message): Promise<void> {
    await tx.message.create({ data: message });
    await tx.conversation.update({
      where: { id: message.conversationId },
      data: { lastMessageAt: message.sentAt },
    });
  }

  /** Marca como lidas as mensagens do outro lado até `upTo` (inclusive); devolve quantas. */
  async markRead(
    tx: TransactionContext,
    input: {
      conversationId: string;
      readerId: string;
      upTo: { sentAt: Date; id: string };
      at: Date;
    },
  ): Promise<number> {
    const { count } = await tx.message.updateMany({
      where: {
        conversationId: input.conversationId,
        senderId: { not: input.readerId },
        readAt: null,
        OR: [
          { sentAt: { lt: input.upTo.sentAt } },
          { sentAt: input.upTo.sentAt, id: { lte: input.upTo.id } },
        ],
      },
      data: { readAt: input.at },
    });
    return count;
  }
}
