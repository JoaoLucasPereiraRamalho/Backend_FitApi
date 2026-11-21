import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiPage,
  ApiZodQuery,
  ZodValidationPipe,
  type PageEnvelope,
} from '../../shared-kernel/http/index.js';
import { studentListItemResponse } from './schemas/responses.schema.js';
import { listStudentsQuerySchema, type ListStudentsQuery } from './schemas/students-list.schema.js';
import { StudentsListService, type StudentListItem } from './students-list.service.js';

@ApiTags('students')
@Roles('TRAINER')
@Controller('students')
export class StudentsListController {
  constructor(private readonly students: StudentsListService) {}

  /** GET /v1/students — carteira do treinador, com busca, filtro e ordenação. */
  @ApiOperation({ summary: 'Alunos com vínculo ativo do treinador (busca, status, ordenação)' })
  @ApiZodQuery(listStudentsQuerySchema)
  @ApiPage('Página de alunos', studentListItemResponse)
  @Get()
  list(
    @CurrentUser() trainer: AuthenticatedUser,
    @Query(new ZodValidationPipe(listStudentsQuerySchema)) query: ListStudentsQuery,
  ): Promise<PageEnvelope<StudentListItem>> {
    return this.students.list(trainer, query);
  }
}
