import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiNoContent,
  ApiPage,
  ApiZodBody,
  ApiZodParam,
  ApiZodQuery,
  ZodValidationPipe,
  type PageEnvelope,
} from '../../shared-kernel/http/index.js';
import {
  startVideoResponse,
  videoResponse,
  videoUploadResponse,
} from './schemas/responses.schema.js';
import {
  listMyVideosQuerySchema,
  startVideoSchema,
  videoIdParamSchema,
  type ListMyVideosQuery,
  type StartVideoInput,
} from './schemas/videos.schema.js';
import type { VideoResponse } from './videos.mapper.js';
import { VideosService, type VideoUpload } from './videos.service.js';

@ApiTags('videos')
@Roles('STUDENT')
@Controller('me/videos')
export class StudentVideosController {
  constructor(private readonly videos: VideosService) {}

  /** POST /v1/me/videos */
  @ApiOperation({ summary: 'Inicia o envio de um vídeo de técnica (URLs das partes)' })
  @ApiZodBody(startVideoSchema)
  @ApiData(201, 'Vídeo em envio e URLs das partes', startVideoResponse)
  @ApiErrors('LINK_NOT_ACTIVE', 'VIDEO_DAILY_LIMIT')
  @Post()
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(startVideoSchema)) body: StartVideoInput,
  ): Promise<{ video: VideoResponse; upload: VideoUpload }> {
    return this.videos.start(user, body);
  }

  /** GET /v1/me/videos */
  @ApiOperation({ summary: 'Histórico de vídeos do aluno, mais recentes primeiro' })
  @ApiZodQuery(listMyVideosQuerySchema)
  @ApiPage('Página de vídeos', videoResponse)
  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listMyVideosQuerySchema)) query: ListMyVideosQuery,
  ): Promise<PageEnvelope<VideoResponse>> {
    return this.videos.listMine(user, query);
  }

  /** GET /v1/me/videos/:videoId */
  @ApiOperation({ summary: 'Detalhe do vídeo, com a URL para assistir e o comentário' })
  @ApiZodParam('videoId', videoIdParamSchema)
  @ApiData(200, 'Vídeo', videoResponse)
  @ApiErrors('NOT_FOUND')
  @Get(':videoId')
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('videoId', new ZodValidationPipe(videoIdParamSchema)) videoId: string,
  ): Promise<VideoResponse> {
    return this.videos.mine(user, videoId);
  }

  /** GET /v1/me/videos/:videoId/upload */
  @ApiOperation({ summary: 'URLs novas e partes já recebidas, para retomar o envio' })
  @ApiZodParam('videoId', videoIdParamSchema)
  @ApiData(200, 'Envio', videoUploadResponse)
  @ApiErrors('NOT_FOUND', 'VIDEO_NOT_UPLOADING')
  @Get(':videoId/upload')
  resume(
    @CurrentUser() user: AuthenticatedUser,
    @Param('videoId', new ZodValidationPipe(videoIdParamSchema)) videoId: string,
  ): Promise<VideoUpload> {
    return this.videos.resume(user, videoId);
  }

  /** POST /v1/me/videos/:videoId/complete */
  @ApiOperation({ summary: 'Fecha o envio: confere tamanho e formato e avisa o treinador' })
  @ApiZodParam('videoId', videoIdParamSchema)
  @ApiData(200, 'Vídeo enviado', videoResponse)
  @ApiErrors(
    'NOT_FOUND',
    'VIDEO_NOT_UPLOADING',
    'VIDEO_UPLOAD_INCOMPLETE',
    'FILE_TOO_LARGE',
    'UNSUPPORTED_MEDIA_TYPE',
  )
  @HttpCode(HttpStatus.OK)
  @Post(':videoId/complete')
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('videoId', new ZodValidationPipe(videoIdParamSchema)) videoId: string,
  ): Promise<VideoResponse> {
    return this.videos.complete(user, videoId);
  }

  /** DELETE /v1/me/videos/:videoId */
  @ApiOperation({ summary: 'Cancela o envio ou apaga o vídeo' })
  @ApiZodParam('videoId', videoIdParamSchema)
  @ApiNoContent('Vídeo removido')
  @ApiErrors('NOT_FOUND')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':videoId')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('videoId', new ZodValidationPipe(videoIdParamSchema)) videoId: string,
  ): Promise<void> {
    return this.videos.remove(user, videoId);
  }
}
