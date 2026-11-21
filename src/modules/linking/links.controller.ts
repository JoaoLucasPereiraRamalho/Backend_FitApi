import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiErrors, ApiNoContent, ApiZodParam } from '../../shared-kernel/http/index.js';
import { Controller, Delete, HttpCode, HttpStatus, Param, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { ZodValidationPipe } from '../../shared-kernel/http/index.js';
import { LinksService } from './links.service.js';
import { studentIdSchema } from './schemas/student-id.schema.js';
import { StudentOwnershipGuard } from './student-ownership.guard.js';

@ApiTags('links')
@Controller()
export class LinksController {
  constructor(private readonly links: LinksService) {}

  /** DELETE /v1/me/link — o aluno encerra o vínculo; o histórico é mantido. */
  @ApiOperation({ summary: 'Aluno encerra o vínculo (histórico mantido)' })
  @ApiNoContent('Vínculo encerrado')
  @ApiErrors('LINK_NOT_ACTIVE')
  @Roles('STUDENT')
  @Delete('me/link')
  @HttpCode(HttpStatus.NO_CONTENT)
  async leave(@CurrentUser() student: AuthenticatedUser): Promise<void> {
    await this.links.leaveTrainer(student);
  }

  /** DELETE /v1/students/:studentId/link — o treinador remove o aluno da carteira. */
  @ApiOperation({ summary: 'Treinador remove o aluno da carteira (histórico mantido)' })
  @ApiZodParam('studentId', studentIdSchema)
  @ApiNoContent('Vínculo encerrado')
  @ApiErrors('NOT_FOUND')
  @Roles('TRAINER')
  @UseGuards(StudentOwnershipGuard)
  @Delete('students/:studentId/link')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() trainer: AuthenticatedUser,
    @Param('studentId', new ZodValidationPipe(studentIdSchema)) studentId: string,
  ): Promise<void> {
    await this.links.removeStudent(trainer, studentId);
  }
}
