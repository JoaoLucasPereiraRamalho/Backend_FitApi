import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiZodBody,
  ApiZodParam,
  ZodValidationPipe,
} from '../../shared-kernel/http/index.js';
import type { FileResponse, UploadTargetResponse } from './file.mapper.js';
import { FilesService } from './files.service.js';
import {
  fileIdSchema,
  requestUploadSchema,
  type RequestUploadInput,
} from './schemas/files.schema.js';
import { fileResponse, uploadTargetResponse } from './schemas/responses.schema.js';

@ApiTags('files')
@Controller('files')
export class FilesController {
  constructor(private readonly files: FilesService) {}

  /** POST /v1/files/uploads — URL assinada para o PUT direto no armazenamento. */
  @ApiOperation({ summary: 'Pede a URL assinada de envio (tipo e tamanho declarados)' })
  @ApiZodBody(requestUploadSchema)
  @ApiData(201, 'Arquivo pendente; envie com PUT e confirme', uploadTargetResponse)
  @ApiErrors('FILE_TOO_LARGE', 'UNSUPPORTED_MEDIA_TYPE')
  @Post('uploads')
  @HttpCode(HttpStatus.CREATED)
  requestUpload(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(requestUploadSchema)) body: RequestUploadInput,
  ): Promise<UploadTargetResponse> {
    return this.files.requestUpload(user, body);
  }

  /** POST /v1/files/:fileId/complete — confere tipo e tamanho reais e libera o arquivo. */
  @ApiOperation({ summary: 'Confirma o envio: confere tipo real (conteúdo) e tamanho' })
  @ApiZodParam('fileId', fileIdSchema)
  @ApiData(200, 'Arquivo pronto para uso', fileResponse)
  @ApiErrors('NOT_FOUND', 'FILE_TOO_LARGE', 'UNSUPPORTED_MEDIA_TYPE')
  @Post(':fileId/complete')
  @HttpCode(HttpStatus.OK)
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('fileId', new ZodValidationPipe(fileIdSchema)) fileId: string,
  ): Promise<FileResponse> {
    return this.files.complete(user, fileId);
  }
}
