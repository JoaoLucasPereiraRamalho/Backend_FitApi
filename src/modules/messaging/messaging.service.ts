import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Conversation, Message } from '../../generated/prisma/client.js';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork, type TransactionContext } from '../../platform/database/index.js';
import { OutboxWriter } from '../../platform/outbox/index.js';
import {
  REALTIME_PUBLISHER,
  RealtimeHub,
  type RealtimePublisher,
} from '../../platform/realtime/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError, ValidationError } from '../../shared-kernel/errors/index.js';
import { buildPage, decodeCursor, type PageEnvelope } from '../../shared-kernel/http/index.js';
import { LinkingQueries } from '../linking/index.js';
import {
  MESSAGE_CREATED,
  MESSAGE_READ,
  type MessageCreatedPayload,
  type MessageReadPayload,
} from './events.js';
import { MessagesRepository } from './messages.repository.js';
import { ConversationReadOnlyError, MessageIdConflictError } from './messaging.errors.js';
import {
  CHAT_FILES,
  PARTICIPANT_DIRECTORY,
  type ChatAttachment,
  type ChatFiles,
  type ParticipantDirectory,
} from './messaging.ports.js';
import type {
  MessagesQuery,
  ReadMessagesInput,
  SendMessageInput,
} from './schemas/messaging.schema.js';

type Participant = { id: string; name: string; role: 'TRAINER' | 'STUDENT' };

export interface MessageView {
  id: string;
  conversationId: string;
  sender: Participant;
  text: string | null;
  attachment: ChatAttachment | null;
  sentAt: string;
  readAt: string | null;
  status: 'SENT' | 'READ';
}

export interface ConversationView {
  id: string;
  participant: Participant;
  lastMessage: {
    text: string | null;
    hasAttachment: boolean;
    sentAt: string;
    fromMe: boolean;
  } | null;
  unreadCount: number;
  readOnly: boolean;
}

export interface ReadView {
  conversationId: string;
  upToMessageId: string;
  readAt: string;
  marked: number;
}

const cursorSchema = z.object({ sentAt: z.iso.datetime(), id: z.uuid() });

/** Chat treinador ↔ aluno: uma conversa por vínculo, só os dois participantes leem e escrevem. */
@Injectable()
export class MessagingService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly messages: MessagesRepository,
    private readonly linking: LinkingQueries,
    @Inject(PARTICIPANT_DIRECTORY) private readonly directory: ParticipantDirectory,
    private readonly outbox: OutboxWriter,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
    @Inject(REALTIME_PUBLISHER) private readonly realtime: RealtimePublisher,
    private readonly hub: RealtimeHub,
    @Inject(CHAT_FILES) private readonly files: ChatFiles,
  ) {}

  /** GET /conversations. A conversa de cada vínculo nasce aqui na primeira vez (idempotente). */
  async conversations(user: AuthenticatedUser): Promise<ConversationView[]> {
    const links = await this.linking.linksOf(user.id);
    const now = this.clock.now();
    const rows = await this.uow.run(async (tx) => {
      for (const link of links) {
        await this.messages.ensureConversation(tx, {
          id: this.ids.next(),
          linkId: link.linkId,
          trainerId: link.trainerId,
          studentId: link.studentId,
          createdAt: now,
          lastMessageAt: null,
        });
      }
      return this.messages.conversationsOf(tx, user.id);
    });
    const active = new Set(links.filter((link) => link.active).map((link) => link.linkId));
    const people = await this.directory.summariesOf(rows.map((row) => otherOf(row, user.id)));
    return rows.map((row) => ({
      id: row.id,
      participant: participantOf(people, otherOf(row, user.id)),
      lastMessage: row.lastMessage
        ? {
            text: row.lastMessage.text,
            hasAttachment: row.lastMessage.attachmentFileId !== null,
            sentAt: row.lastMessage.sentAt.toISOString(),
            fromMe: row.lastMessage.senderId === user.id,
          }
        : null,
      unreadCount: row.unreadCount,
      readOnly: !active.has(row.linkId),
    }));
  }

  /** GET /conversations/:id/messages, mais recentes primeiro. */
  async history(
    user: AuthenticatedUser,
    conversationId: string,
    query: MessagesQuery,
  ): Promise<PageEnvelope<MessageView>> {
    const after = query.cursor ? decodeCursor(query.cursor, cursorSchema) : null;
    const rows = await this.uow.run(async (tx) => {
      await this.participantConversation(tx, user.id, conversationId);
      return this.messages.messages(tx, conversationId, {
        after: after ? { sentAt: new Date(after.sentAt), id: after.id } : undefined,
        limit: query.limit,
      });
    });
    const people = await this.directory.summariesOf(rows.map((row) => row.senderId));
    const files = await this.attachmentsOf(rows);
    return buildPage(
      rows,
      query.limit,
      (row) => toView(row, people, files),
      (row) => ({ sentAt: row.sentAt.toISOString(), id: row.id }),
    );
  }

  /**
   * POST /conversations/:id/messages. Reenviar o mesmo messageId (resposta perdida, fila do app)
   * devolve a mensagem já gravada; com outro conteúdo é 409. Vínculo encerrado: só leitura.
   */
  async send(
    user: AuthenticatedUser,
    conversationId: string,
    input: SendMessageInput,
  ): Promise<MessageView> {
    const text = input.text && input.text.length > 0 ? input.text : null;
    const attachmentFileId = input.attachmentFileId ?? null;
    if (attachmentFileId && !(await this.files.usable(attachmentFileId, user.id))) {
      throw new ValidationError([
        {
          field: 'attachmentFileId',
          rule: 'file',
          message: 'Envie o arquivo (imagem ou PDF) antes de anexar.',
        },
      ]);
    }
    const { message, recipientId } = await this.uow.run(async (tx) => {
      const conversation = await this.participantConversation(tx, user.id, conversationId);
      const existing = await this.messages.findMessage(tx, input.messageId);
      if (existing) {
        const same =
          existing.conversationId === conversationId &&
          existing.senderId === user.id &&
          existing.text === text &&
          existing.attachmentFileId === attachmentFileId;
        if (!same) throw new MessageIdConflictError();
        return { message: existing, recipientId: null };
      }
      const link = await this.linking.linkById(conversation.linkId);
      if (!link?.active) throw new ConversationReadOnlyError();
      const row: Message = {
        id: input.messageId,
        conversationId,
        senderId: user.id,
        text,
        attachmentFileId,
        sentAt: this.clock.now(),
        readAt: null,
      };
      await this.messages.insertMessage(tx, row);
      const payload: MessageCreatedPayload = {
        messageId: row.id,
        conversationId,
        senderId: user.id,
        recipientId: otherOf(conversation, user.id),
        // Conectado recebe pelo WebSocket; a notificação fica no app, sem push.
        recipientOnline: this.hub.isConnected(otherOf(conversation, user.id)),
      };
      await this.outbox.append(tx, { type: MESSAGE_CREATED, payload });
      return { message: row, recipientId: payload.recipientId };
    });
    const people = await this.directory.summariesOf([message.senderId]);
    const view = toView(message, people, await this.attachmentsOf([message]));
    // Só a mensagem nova é avisada; o reenvio do mesmo messageId não repete o aviso.
    if (recipientId) {
      await this.realtime.publish({
        userIds: [message.senderId, recipientId],
        event: 'message.created',
        data: view,
      });
    }
    return view;
  }

  /** POST /conversations/:id/read: lidas as do outro lado até a mensagem indicada. */
  async read(
    user: AuthenticatedUser,
    conversationId: string,
    input: ReadMessagesInput,
  ): Promise<ReadView> {
    const readAt = this.clock.now();
    const result = await this.uow.run(async (tx) => {
      const conversation = await this.participantConversation(tx, user.id, conversationId);
      const upTo = await this.messages.findMessage(tx, input.upToMessageId);
      if (!upTo || upTo.conversationId !== conversationId) {
        throw new NotFoundError('Mensagem não encontrada.');
      }
      const marked = await this.messages.markRead(tx, {
        conversationId,
        readerId: user.id,
        upTo: { sentAt: upTo.sentAt, id: upTo.id },
        at: readAt,
      });
      if (marked > 0) {
        const payload: MessageReadPayload = {
          conversationId,
          readerId: user.id,
          otherId: otherOf(conversation, user.id),
          upToMessageId: upTo.id,
          readAt: readAt.toISOString(),
        };
        await this.outbox.append(tx, { type: MESSAGE_READ, payload });
      }
      return {
        view: { conversationId, upToMessageId: upTo.id, readAt: readAt.toISOString(), marked },
        otherId: otherOf(conversation, user.id),
      };
    });
    if (result.view.marked > 0) {
      await this.realtime.publish({
        userIds: [result.otherId],
        event: 'message.read',
        data: {
          conversationId,
          upToMessageId: result.view.upToMessageId,
          readAt: result.view.readAt,
        },
      });
    }
    return result.view;
  }

  /** Mensagem com remetente, para quem avisa o destinatário (consumidor de MessageCreated). */
  async messageForNotice(messageId: string): Promise<MessageView | null> {
    const message = await this.uow.run((tx) => this.messages.findMessage(tx, messageId));
    if (!message) return null;
    return toView(
      message,
      await this.directory.summariesOf([message.senderId]),
      await this.attachmentsOf([message]),
    );
  }

  /** GET /conversations/:id/messages/:messageId/attachment-url: só para quem participa. */
  async attachmentUrl(
    user: AuthenticatedUser,
    conversationId: string,
    messageId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    const message = await this.uow.run(async (tx) => {
      await this.participantConversation(tx, user.id, conversationId);
      return this.messages.findMessage(tx, messageId);
    });
    const url =
      message?.conversationId === conversationId && message.attachmentFileId
        ? await this.files.downloadUrl(message.attachmentFileId)
        : null;
    if (!url) throw new NotFoundError('Anexo não encontrado.');
    return url;
  }

  private async attachmentsOf(messages: Message[]): Promise<Map<string, ChatAttachment>> {
    const ids = messages.flatMap((m) => (m.attachmentFileId ? [m.attachmentFileId] : []));
    return ids.length ? this.files.summaries(ids) : new Map();
  }

  /** Conversa de outros (ou inexistente) é 404, nunca 403. */
  private async participantConversation(
    tx: TransactionContext,
    userId: string,
    conversationId: string,
  ): Promise<Conversation> {
    const conversation = await this.messages.findConversation(tx, conversationId);
    if (!conversation || (conversation.trainerId !== userId && conversation.studentId !== userId)) {
      throw new NotFoundError('Conversa não encontrada.');
    }
    return conversation;
  }
}

const otherOf = (conversation: Pick<Conversation, 'trainerId' | 'studentId'>, userId: string) =>
  conversation.trainerId === userId ? conversation.studentId : conversation.trainerId;

function participantOf(people: Map<string, Participant>, id: string): Participant {
  return people.get(id) ?? { id, name: 'Usuário removido', role: 'STUDENT' };
}

function toView(
  message: Message,
  people: Map<string, Participant>,
  files: Map<string, ChatAttachment>,
): MessageView {
  return {
    id: message.id,
    conversationId: message.conversationId,
    sender: participantOf(people, message.senderId),
    text: message.text,
    attachment: (message.attachmentFileId && files.get(message.attachmentFileId)) || null,
    sentAt: message.sentAt.toISOString(),
    readAt: message.readAt?.toISOString() ?? null,
    status: message.readAt ? 'READ' : 'SENT',
  };
}
