import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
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
  pageQuerySchema,
  ZodValidationPipe,
  type PageEnvelope,
  type PageQuery,
} from '../../shared-kernel/http/index.js';
import { StudentOwnershipGuard } from '../linking/index.js';
import { noteBodySchema, noteIdSchema, type NoteBody } from './schemas/notes.schema.js';
import { studentOverviewResponse, trainerNoteResponse } from './schemas/responses.schema.js';
import { studentIdSchema } from './schemas/student-id.schema.js';
import {
  StudentOverviewService,
  type StudentOverviewResponse,
} from './student-overview.service.js';
import { TrainerNotesService, type TrainerNoteResponse } from './trainer-notes.service.js';

const studentId = new ZodValidationPipe(studentIdSchema);

/** Perfil do aluno no painel do treinador: resumo e anotações privadas. */
@ApiTags('students')
@Roles('TRAINER')
@UseGuards(StudentOwnershipGuard)
@Controller('students/:studentId')
export class StudentProfileController {
  constructor(
    private readonly overview: StudentOverviewService,
    private readonly notes: TrainerNotesService,
  ) {}

  /** GET /v1/students/:studentId */
  @ApiOperation({ summary: 'Resumo do aluno (cabeçalho e Visão geral)' })
  @ApiZodParam('studentId', studentIdSchema)
  @ApiData(200, 'Resumo do aluno com vínculo ativo', studentOverviewResponse)
  @ApiErrors('NOT_FOUND')
  @Get()
  summary(
    @CurrentUser() trainer: AuthenticatedUser,
    @Param('studentId', studentId) id: string,
  ): Promise<StudentOverviewResponse> {
    return this.overview.overview(trainer, id);
  }

  /** GET /v1/students/:studentId/notes */
  @ApiOperation({ summary: 'Anotações privadas do treinador sobre o aluno, mais recentes antes' })
  @ApiZodParam('studentId', studentIdSchema)
  @ApiZodQuery(pageQuerySchema)
  @ApiPage('Página de anotações', trainerNoteResponse)
  @ApiErrors('NOT_FOUND')
  @Get('notes')
  listNotes(
    @CurrentUser() trainer: AuthenticatedUser,
    @Param('studentId', studentId) id: string,
    @Query(new ZodValidationPipe(pageQuerySchema)) query: PageQuery,
  ): Promise<PageEnvelope<TrainerNoteResponse>> {
    return this.notes.list(trainer, id, query);
  }

  /** POST /v1/students/:studentId/notes */
  @ApiOperation({ summary: 'Nova anotação privada (o aluno nunca vê)' })
  @ApiZodParam('studentId', studentIdSchema)
  @ApiZodBody(noteBodySchema)
  @ApiData(201, 'Anotação criada', trainerNoteResponse)
  @ApiErrors('NOT_FOUND')
  @Post('notes')
  @HttpCode(HttpStatus.CREATED)
  createNote(
    @CurrentUser() trainer: AuthenticatedUser,
    @Param('studentId', studentId) id: string,
    @Body(new ZodValidationPipe(noteBodySchema)) body: NoteBody,
  ): Promise<TrainerNoteResponse> {
    return this.notes.create(trainer, id, body.content);
  }

  /** PATCH /v1/students/:studentId/notes/:noteId */
  @ApiOperation({ summary: 'Edita uma anotação privada' })
  @ApiZodParam('studentId', studentIdSchema)
  @ApiZodParam('noteId', noteIdSchema)
  @ApiZodBody(noteBodySchema)
  @ApiData(200, 'Anotação atualizada', trainerNoteResponse)
  @ApiErrors('NOT_FOUND')
  @Patch('notes/:noteId')
  updateNote(
    @CurrentUser() trainer: AuthenticatedUser,
    @Param('studentId', studentId) id: string,
    @Param('noteId', new ZodValidationPipe(noteIdSchema)) noteId: string,
    @Body(new ZodValidationPipe(noteBodySchema)) body: NoteBody,
  ): Promise<TrainerNoteResponse> {
    return this.notes.update(trainer, id, noteId, body.content);
  }

  /** DELETE /v1/students/:studentId/notes/:noteId */
  @ApiOperation({ summary: 'Apaga uma anotação privada' })
  @ApiZodParam('studentId', studentIdSchema)
  @ApiZodParam('noteId', noteIdSchema)
  @ApiNoContent('Anotação apagada')
  @ApiErrors('NOT_FOUND')
  @Delete('notes/:noteId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteNote(
    @CurrentUser() trainer: AuthenticatedUser,
    @Param('studentId', studentId) id: string,
    @Param('noteId', new ZodValidationPipe(noteIdSchema)) noteId: string,
  ): Promise<void> {
    await this.notes.remove(trainer, id, noteId);
  }
}
