import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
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
import { pendingVideosResponse, videoResponse } from './schemas/responses.schema.js';
import {
  listTrainerVideosQuerySchema,
  reviewVideoSchema,
  videoIdParamSchema,
  type ListTrainerVideosQuery,
  type ReviewVideoInput,
} from './schemas/videos.schema.js';
import type { VideoResponse } from './videos.mapper.js';
import { VideosService } from './videos.service.js';

@ApiTags('videos')
@Roles('TRAINER')
@Controller('videos')
export class TrainerVideosController {
  constructor(private readonly videos: VideosService) {}

  /** GET /v1/videos */
  @ApiOperation({ summary: 'Vídeos recebidos dos alunos vinculados, mais recentes primeiro' })
  @ApiZodQuery(listTrainerVideosQuerySchema)
  @ApiPage('Página de vídeos', videoResponse)
  @ApiErrors('NOT_FOUND')
  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listTrainerVideosQuerySchema)) query: ListTrainerVideosQuery,
  ): Promise<PageEnvelope<VideoResponse>> {
    return this.videos.listReceived(user, query);
  }

  /** GET /v1/videos/pending-count */
  @ApiOperation({ summary: 'Quantos vídeos aguardam revisão (indicador da aba)' })
  @ApiData(200, 'Pendentes', pendingVideosResponse)
  @Get('pending-count')
  pendingCount(@CurrentUser() user: AuthenticatedUser): Promise<{ pending: number }> {
    return this.videos.pendingCount(user);
  }

  /** GET /v1/videos/:videoId */
  @ApiOperation({ summary: 'Detalhe do vídeo, com a URL para assistir' })
  @ApiZodParam('videoId', videoIdParamSchema)
  @ApiData(200, 'Vídeo', videoResponse)
  @ApiErrors('NOT_FOUND')
  @Get(':videoId')
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('videoId', new ZodValidationPipe(videoIdParamSchema)) videoId: string,
  ): Promise<VideoResponse> {
    return this.videos.received(user, videoId);
  }

  /** POST /v1/videos/:videoId/review */
  @ApiOperation({ summary: 'Marca como revisado, com comentário opcional para o aluno' })
  @ApiZodParam('videoId', videoIdParamSchema)
  @ApiZodBody(reviewVideoSchema)
  @ApiData(200, 'Vídeo revisado', videoResponse)
  @ApiErrors('NOT_FOUND')
  @HttpCode(HttpStatus.OK)
  @Post(':videoId/review')
  review(
    @CurrentUser() user: AuthenticatedUser,
    @Param('videoId', new ZodValidationPipe(videoIdParamSchema)) videoId: string,
    @Body(new ZodValidationPipe(reviewVideoSchema)) body: ReviewVideoInput,
  ): Promise<VideoResponse> {
    return this.videos.review(user, videoId, body);
  }
}
