import { Body, Controller, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { InviteCreationRateLimit } from '../../platform/rate-limit/index.js';
import { CurrentUser, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { ApiData, ApiZodBody, ZodValidationPipe } from '../../shared-kernel/http/index.js';
import { FeedbackService } from './feedback.service.js';
import {
  feedbackResponse,
  sendFeedbackSchema,
  type SendFeedbackInput,
} from './schemas/feedback.schema.js';

const VERSION = /^\d+\.\d+\.\d+$/;

@ApiTags('feedback')
@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  /** POST /v1/feedback */
  @ApiOperation({ summary: 'Envia feedback do beta (problema, sugestão ou dúvida)' })
  @ApiZodBody(sendFeedbackSchema)
  @ApiData(201, 'Feedback recebido', feedbackResponse)
  // Mesmo teto da criação de convites: 20 por hora por IP.
  @InviteCreationRateLimit()
  @HttpCode(HttpStatus.CREATED)
  @Post()
  send(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(sendFeedbackSchema)) body: SendFeedbackInput,
    @Headers('x-client') client?: string,
    @Headers('x-app-version') appVersion?: string,
  ): Promise<{ id: string; createdAt: string }> {
    return this.feedback.send(user, body, {
      client: client === 'mobile' ? 'MOBILE' : 'WEB',
      appVersion: appVersion && VERSION.test(appVersion) ? appVersion : null,
    });
  }
}
