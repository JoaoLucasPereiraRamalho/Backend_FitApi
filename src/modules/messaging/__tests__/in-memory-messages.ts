import type { Conversation, Message } from '../../../generated/prisma/client.js';
import type { ConversationRow, MessagesRepository } from '../messages.repository.js';

const bySentDesc = (a: Message, b: Message) =>
  b.sentAt.getTime() - a.sentAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/** Conversas e mensagens em memória, com a conversa única por vínculo. */
export class InMemoryMessages {
  conversations: Conversation[] = [];
  messages: Message[] = [];

  readonly repository = {
    ensureConversation: (_tx: unknown, conversation: Conversation) => {
      const existing = this.conversations.find((c) => c.linkId === conversation.linkId);
      if (existing) return Promise.resolve({ ...existing });
      this.conversations.push({ ...conversation });
      return Promise.resolve({ ...conversation });
    },
    findConversation: (_tx: unknown, id: string) =>
      Promise.resolve(this.conversations.find((c) => c.id === id) ?? null),
    conversationsOf: (_tx: unknown, userId: string): Promise<ConversationRow[]> =>
      Promise.resolve(
        this.conversations
          .filter((c) => c.trainerId === userId || c.studentId === userId)
          .sort((a, b) => (b.lastMessageAt?.getTime() ?? 0) - (a.lastMessageAt?.getTime() ?? 0))
          .map((c) => {
            const own = this.messages.filter((m) => m.conversationId === c.id).sort(bySentDesc);
            return {
              ...c,
              lastMessage: own[0] ?? null,
              unreadCount: own.filter((m) => m.readAt === null && m.senderId !== userId).length,
            };
          }),
      ),
    messages: (
      _tx: unknown,
      conversationId: string,
      options: { after?: { sentAt: Date; id: string }; limit: number },
    ) =>
      Promise.resolve(
        this.messages
          .filter((m) => m.conversationId === conversationId)
          .sort(bySentDesc)
          .filter(
            (m) =>
              !options.after ||
              m.sentAt < options.after.sentAt ||
              (m.sentAt.getTime() === options.after.sentAt.getTime() && m.id < options.after.id),
          )
          .slice(0, options.limit + 1)
          .map((m) => ({ ...m })),
      ),
    findMessage: (_tx: unknown, id: string) =>
      Promise.resolve(this.messages.find((m) => m.id === id) ?? null),
    insertMessage: (_tx: unknown, message: Message) => {
      this.messages.push({ ...message });
      const conversation = this.conversations.find((c) => c.id === message.conversationId);
      if (conversation) conversation.lastMessageAt = message.sentAt;
      return Promise.resolve();
    },
    markRead: (
      _tx: unknown,
      input: {
        conversationId: string;
        readerId: string;
        upTo: { sentAt: Date; id: string };
        at: Date;
      },
    ) => {
      let count = 0;
      for (const m of this.messages) {
        const notAfter =
          m.sentAt < input.upTo.sentAt ||
          (m.sentAt.getTime() === input.upTo.sentAt.getTime() && m.id <= input.upTo.id);
        if (
          m.conversationId === input.conversationId &&
          m.senderId !== input.readerId &&
          m.readAt === null &&
          notAfter
        ) {
          m.readAt = input.at;
          count += 1;
        }
      }
      return Promise.resolve(count);
    },
  } as unknown as MessagesRepository;
}
