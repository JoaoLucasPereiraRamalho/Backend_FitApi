import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiData, ApiErrors, ApiZodBody } from '../../shared-kernel/http/index.js';
import { studentRegistrationResponse } from './schemas/responses.schema.js';
import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { EmailSendingRateLimit } from '../../platform/rate-limit/index.js';
import { Public } from '../../shared-kernel/auth/index.js';
import { ZodValidationPipe } from '../../shared-kernel/http/index.js';
import {
  registerStudentSchema,
  type RegisterStudentInput,
} from './schemas/register-student.schema.js';
import {
  StudentOnboardingService,
  type StudentRegistrationResponse,
} from './student-onboarding.service.js';

/**
 * POST /auth/register/student fica no linking porque o cadastro com convite cria o vínculo na
 * mesma transação, e identity não pode depender de linking (docs/ESTRUTURA.md, seção 5).
 */
@ApiTags('auth')
@Public()
@Controller('auth')
export class StudentRegistrationController {
  constructor(private readonly onboarding: StudentOnboardingService) {}

  @ApiOperation({
    summary: 'Cadastro de aluno; com inviteToken, já vinculado ao treinador',
    description: 'Convite inválido recusa o cadastro inteiro e nenhuma conta é criada.',
  })
  @ApiZodBody(registerStudentSchema)
  @ApiData(201, 'Aluno criado (link null para aluno autônomo)', studentRegistrationResponse)
  @ApiErrors('EMAIL_ALREADY_EXISTS', 'NOT_FOUND', 'INVITE_EXPIRED', 'INVITE_REVOKED', 'INVITE_USED')
  @EmailSendingRateLimit()
  @Post('register/student')
  @HttpCode(HttpStatus.CREATED)
  register(
    @Body(new ZodValidationPipe(registerStudentSchema)) body: RegisterStudentInput,
  ): Promise<StudentRegistrationResponse> {
    const { acceptedTerms: _accepted, ...command } = body;
    return this.onboarding.register(command);
  }
}
