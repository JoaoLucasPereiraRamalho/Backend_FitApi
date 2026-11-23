import { z } from 'zod';
import { pageQuerySchema } from '../../../shared-kernel/http/index.js';

export const MAX_MESSAGE_LENGTH = 2000;

export const conversationIdSchema = z.uuid();

/** POST /conversations/:id/messages. messageId (UUID gerado no cliente) é a chave de idempotência. */
export const sendMessageSchema = z
  .object({
    messageId: z.uuid(),
    text: z.string().trim().max(MAX_MESSAGE_LENGTH).optional(),
    // Arquivo já confirmado em /files (purpose CHAT_ATTACHMENT), do próprio remetente.
    attachmentFileId: z.uuid().optional(),
  })
  .refine((body) => (body.text?.length ?? 0) > 0 || body.attachmentFileId !== undefined, {
    message: 'Escreva a mensagem ou anexe um arquivo.',
    path: ['text'],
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
  attachment: z
    .object({
      fileId: z.uuid(),
      fileName: z.string(),
      contentType: z.string(),
      sizeBytes: z.number().int(),
    })
    .nullable(),
  sentAt: z.iso.datetime(),
  readAt: z.iso.datetime().nullable(),
  status: z.enum(['SENT', 'READ']),
});

export const messageIdSchema = z.uuid();
export const attachmentUrlResponse = z.object({ url: z.url(), expiresAt: z.iso.datetime() });

export const conversationResponse = z.object({
  id: z.uuid(),
  participant,
  lastMessage: z
    .object({
      text: z.string().nullable(),
      hasAttachment: z.boolean(),
      sentAt: z.iso.datetime(),
      fromMe: z.boolean(),
    })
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
