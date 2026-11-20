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
@Public()
@Controller('auth')
export class StudentRegistrationController {
  constructor(private readonly onboarding: StudentOnboardingService) {}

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
