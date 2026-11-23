import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiPage,
  ApiZodBody,
  ApiZodParam,
  ApiZodQuery,
  ZodValidationPipe,
  type PageEnvelope,
} from '../../shared-kernel/http/index.js';
import {
  MessagingService,
  type ConversationView,
  type MessageView,
  type ReadView,
} from './messaging.service.js';
import {
  conversationIdSchema,
  conversationResponse,
  messageResponse,
  messagesQuerySchema,
  attachmentUrlResponse,
  messageIdSchema,
  readMessagesSchema,
  readResponse,
  sendMessageSchema,
  type MessagesQuery,
  type ReadMessagesInput,
  type SendMessageInput,
} from './schemas/messaging.schema.js';
import { z } from 'zod';

@ApiTags('messaging')
@Controller('conversations')
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  /** GET /v1/conversations */
  @ApiOperation({ summary: 'Conversas do usuário com a última mensagem e as não lidas' })
  @ApiData(200, 'Conversas', z.array(conversationResponse))
  @Get()
  list(@CurrentUser() user: AuthenticatedUser): Promise<ConversationView[]> {
    return this.messaging.conversations(user);
  }

  /** GET /v1/conversations/:conversationId/messages?cursor= */
  @ApiOperation({ summary: 'Histórico da conversa, mais recentes primeiro' })
  @ApiZodParam('conversationId', conversationIdSchema)
  @ApiZodQuery(messagesQuerySchema)
  @ApiPage('Página de mensagens', messageResponse)
  @ApiErrors('NOT_FOUND')
  @Get(':conversationId/messages')
  history(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ZodValidationPipe(conversationIdSchema)) conversationId: string,
    @Query(new ZodValidationPipe(messagesQuerySchema)) query: MessagesQuery,
  ): Promise<PageEnvelope<MessageView>> {
    return this.messaging.history(user, conversationId, query);
  }

  /** POST /v1/conversations/:conversationId/messages */
  @ApiOperation({ summary: 'Envia mensagem (messageId do cliente é a chave de idempotência)' })
  @ApiZodParam('conversationId', conversationIdSchema)
  @ApiZodBody(sendMessageSchema)
  @ApiData(201, 'Mensagem gravada', messageResponse)
  @ApiErrors('NOT_FOUND', 'LINK_NOT_ACTIVE', 'IDEMPOTENCY_CONFLICT')
  @HttpCode(HttpStatus.CREATED)
  @Post(':conversationId/messages')
  send(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ZodValidationPipe(conversationIdSchema)) conversationId: string,
    @Body(new ZodValidationPipe(sendMessageSchema)) body: SendMessageInput,
  ): Promise<MessageView> {
    return this.messaging.send(user, conversationId, body);
  }

  /** POST /v1/conversations/:conversationId/read */
  @ApiOperation({ summary: 'Marca como lidas as mensagens recebidas até a indicada' })
  @ApiZodParam('conversationId', conversationIdSchema)
  @ApiZodBody(readMessagesSchema)
  @ApiData(200, 'Lidas', readResponse)
  @ApiErrors('NOT_FOUND')
  @HttpCode(HttpStatus.OK)
  @Post(':conversationId/read')
  read(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ZodValidationPipe(conversationIdSchema)) conversationId: string,
    @Body(new ZodValidationPipe(readMessagesSchema)) body: ReadMessagesInput,
  ): Promise<ReadView> {
    return this.messaging.read(user, conversationId, body);
  }

  /** GET /v1/conversations/:conversationId/messages/:messageId/attachment-url */
  @ApiOperation({ summary: 'URL assinada do anexo de uma mensagem (só participantes)' })
  @ApiZodParam('conversationId', conversationIdSchema)
  @ApiZodParam('messageId', messageIdSchema)
  @ApiData(200, 'URL de download', attachmentUrlResponse)
  @ApiErrors('NOT_FOUND')
  @Get(':conversationId/messages/:messageId/attachment-url')
  attachmentUrl(
    @CurrentUser() user: AuthenticatedUser,
    @Param('conversationId', new ZodValidationPipe(conversationIdSchema)) conversationId: string,
    @Param('messageId', new ZodValidationPipe(messageIdSchema)) messageId: string,
  ): Promise<{ url: string; expiresAt: string }> {
    return this.messaging.attachmentUrl(user, conversationId, messageId);
  }
}
