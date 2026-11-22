import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import {
  ApiErrors,
  ApiPage,
  ApiZodQuery,
  ZodValidationPipe,
  type PageEnvelope,
} from '../../../shared-kernel/http/index.js';
import { GetTimelineQuery, type TimelineItemView } from '../application/get-timeline.query.js';
import { timelineItemResponse } from './schemas/responses.schema.js';
import { timelineQuerySchema, type TimelineQuery } from './schemas/timeline.schema.js';

@ApiTags('progress')
@Roles('TRAINER')
@Controller('sessions')
export class TimelineController {
  constructor(private readonly timeline: GetTimelineQuery) {}

  /** GET /v1/sessions/timeline?studentId=&cursor= */
  @ApiOperation({ summary: 'Feed de sessões concluídas da carteira (ou de um aluno)' })
  @ApiZodQuery(timelineQuerySchema)
  @ApiPage('Página da timeline', timelineItemResponse)
  @ApiErrors('NOT_FOUND')
  @Get('timeline')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(timelineQuerySchema)) query: TimelineQuery,
  ): Promise<PageEnvelope<TimelineItemView>> {
    return this.timeline.execute(user.id, query);
  }
}
