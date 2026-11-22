import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiPage,
  ApiZodBody,
  ApiZodQuery,
  ZodValidationPipe,
  type PageEnvelope,
} from '../../shared-kernel/http/index.js';
import { NotificationsService, type NotificationResponse } from './notifications.service.js';
import {
  listNotificationsQuerySchema,
  markReadSchema,
  type ListNotificationsQuery,
  type MarkReadInput,
} from './schemas/notifications.schema.js';
import {
  markReadResponse,
  notificationResponse,
  unreadCountResponse,
} from './schemas/responses.schema.js';

@ApiTags('notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  /** GET /v1/notifications?unread=true */
  @ApiOperation({ summary: 'Notificações do usuário (sino), mais recentes primeiro' })
  @ApiZodQuery(listNotificationsQuerySchema)
  @ApiPage('Página de notificações', notificationResponse)
  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listNotificationsQuerySchema)) query: ListNotificationsQuery,
  ): Promise<PageEnvelope<NotificationResponse>> {
    return this.notifications.list(user, query);
  }

  /** GET /v1/notifications/unread-count */
  @ApiOperation({ summary: 'Quantas notificações não lidas (indicador do sino)' })
  @ApiData(200, 'Contador', unreadCountResponse)
  @Get('unread-count')
  unreadCount(@CurrentUser() user: AuthenticatedUser): Promise<{ unread: number }> {
    return this.notifications.unreadCount(user);
  }

  /** POST /v1/notifications/read — `{ ids }` ou `{ all: true }` */
  @ApiOperation({ summary: 'Marca notificações como lidas (as indicadas ou todas)' })
  @ApiZodBody(markReadSchema)
  @ApiData(200, 'Quantas foram marcadas agora', markReadResponse)
  @Post('read')
  @HttpCode(HttpStatus.OK)
  markRead(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(markReadSchema)) body: MarkReadInput,
  ): Promise<{ marked: number }> {
    return this.notifications.markRead(user, body);
  }
}
