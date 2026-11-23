import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiNoContent,
  ApiZodBody,
  ApiZodParam,
  ZodValidationPipe,
} from '../../shared-kernel/http/index.js';
import {
  attachStudentFileSchema,
  downloadUrlResponse,
  studentFileIdSchema,
  studentFileResponse,
  studentIdParamSchema,
  type AttachStudentFileInput,
} from './schemas/student-files.schema.js';
import { StudentFilesService, type StudentFileView } from './student-files.service.js';

@ApiTags('files')
@Controller()
export class StudentFilesController {
  constructor(private readonly studentFiles: StudentFilesService) {}

  /** POST /v1/me/attachments */
  @ApiOperation({ summary: 'Anexa um arquivo enviado pelo aluno (exame, foto) ao perfil dele' })
  @ApiZodBody(attachStudentFileSchema)
  @ApiData(201, 'Arquivo anexado', studentFileResponse)
  @HttpCode(HttpStatus.CREATED)
  @Roles('STUDENT')
  @Post('me/attachments')
  attach(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(attachStudentFileSchema)) body: AttachStudentFileInput,
  ): Promise<StudentFileView> {
    return this.studentFiles.attach(user, body);
  }

  /** GET /v1/me/attachments */
  @ApiOperation({ summary: 'Arquivos que o aluno anexou, mais recentes primeiro' })
  @ApiData(200, 'Arquivos', z.array(studentFileResponse))
  @Roles('STUDENT')
  @Get('me/attachments')
  listMine(@CurrentUser() user: AuthenticatedUser): Promise<StudentFileView[]> {
    return this.studentFiles.listMine(user);
  }

  /** DELETE /v1/me/attachments/:attachmentId */
  @ApiOperation({ summary: 'Remove um arquivo anexado pelo aluno' })
  @ApiZodParam('attachmentId', studentFileIdSchema)
  @ApiNoContent('Arquivo removido')
  @ApiErrors('NOT_FOUND')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles('STUDENT')
  @Delete('me/attachments/:attachmentId')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('attachmentId', new ZodValidationPipe(studentFileIdSchema)) id: string,
  ): Promise<void> {
    return this.studentFiles.removeMine(user, id);
  }

  /** GET /v1/me/attachments/:attachmentId/download-url */
  @ApiOperation({ summary: 'URL assinada para o aluno baixar o próprio arquivo' })
  @ApiZodParam('attachmentId', studentFileIdSchema)
  @ApiData(200, 'URL de download', downloadUrlResponse)
  @ApiErrors('NOT_FOUND')
  @Roles('STUDENT')
  @Get('me/attachments/:attachmentId/download-url')
  downloadMine(
    @CurrentUser() user: AuthenticatedUser,
    @Param('attachmentId', new ZodValidationPipe(studentFileIdSchema)) id: string,
  ): Promise<{ url: string; expiresAt: string }> {
    return this.studentFiles.downloadMine(user, id);
  }

  /** GET /v1/students/:studentId/attachments */
  @ApiOperation({ summary: 'Arquivos do aluno vinculado (a leitura fica registrada para o aluno)' })
  @ApiZodParam('studentId', studentIdParamSchema)
  @ApiData(200, 'Arquivos', z.array(studentFileResponse))
  @ApiErrors('NOT_FOUND')
  @Roles('TRAINER')
  @Get('students/:studentId/attachments')
  listForTrainer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', new ZodValidationPipe(studentIdParamSchema)) studentId: string,
  ): Promise<StudentFileView[]> {
    return this.studentFiles.listForTrainer(user, studentId);
  }

  /** GET /v1/students/:studentId/attachments/:attachmentId/download-url */
  @ApiOperation({ summary: 'URL assinada de um arquivo do aluno vinculado (leitura registrada)' })
  @ApiZodParam('studentId', studentIdParamSchema)
  @ApiZodParam('attachmentId', studentFileIdSchema)
  @ApiData(200, 'URL de download', downloadUrlResponse)
  @ApiErrors('NOT_FOUND')
  @Roles('TRAINER')
  @Get('students/:studentId/attachments/:attachmentId/download-url')
  downloadForTrainer(
    @CurrentUser() user: AuthenticatedUser,
    @Param('studentId', new ZodValidationPipe(studentIdParamSchema)) studentId: string,
    @Param('attachmentId', new ZodValidationPipe(studentFileIdSchema)) id: string,
  ): Promise<{ url: string; expiresAt: string }> {
    return this.studentFiles.downloadForTrainer(user, studentId, id);
  }
}
