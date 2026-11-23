import { z } from 'zod';
import { pageQuerySchema } from '../../../shared-kernel/http/index.js';

export const MAX_MESSAGE_LENGTH = 2000;

export const conversationIdSchema = z.uuid();

/** POST /conversations/:id/messages. messageId (UUID gerado no cliente) é a chave de idempotência. */
export const sendMessageSchema = z.object({
  messageId: z.uuid(),
  text: z.string().trim().min(1, 'Escreva a mensagem.').max(MAX_MESSAGE_LENGTH),
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

/** POST /conversations/:id/read */
export const readMessagesSchema = z.object({ upToMessageId: z.uuid() });
export type ReadMessagesInput = z.infer<typeof readMessagesSchema>;

export const messagesQuerySchema = pageQuerySchema;
export type MessagesQuery = z.infer<typeof messagesQuerySchema>;

const participant = z.object({
  id: z.uuid(),
  name: z.string(),
  role: z.enum(['TRAINER', 'STUDENT']),
});

export const messageResponse = z.object({
  id: z.uuid(),
  conversationId: z.uuid(),
  sender: participant,
  text: z.string().nullable(),
  sentAt: z.iso.datetime(),
  readAt: z.iso.datetime().nullable(),
  status: z.enum(['SENT', 'READ']),
});

export const conversationResponse = z.object({
  id: z.uuid(),
  participant,
  lastMessage: z
    .object({ text: z.string().nullable(), sentAt: z.iso.datetime(), fromMe: z.boolean() })
    .nullable(),
  unreadCount: z.number().int(),
  readOnly: z.boolean().meta({ description: 'Vínculo encerrado: só leitura' }),
});

export const readResponse = z.object({
  conversationId: z.uuid(),
  upToMessageId: z.uuid(),
  readAt: z.iso.datetime(),
  marked: z.number().int(),
});
