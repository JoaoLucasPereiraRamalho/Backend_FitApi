import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ZodValidationPipe } from '../../shared-kernel/http/index.js';
import { AuthService, type LoginResult } from './auth.service.js';
import { IdentityService } from './identity.service.js';
import {
  toTrainerRegistrationResponse,
  type TrainerRegistrationResponse,
} from './identity.mapper.js';
import {
  registerTrainerSchema,
  type RegisterTrainerInput,
} from './schemas/register-trainer.schema.js';
import { loginSchema, type LoginInput } from './schemas/login.schema.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly identity: IdentityService,
    private readonly auth: AuthService,
  ) {}

  /** POST /v1/auth/register/trainer — público. Tokens de sessão chegam no FT-10. */
  @Post('register/trainer')
  @HttpCode(HttpStatus.CREATED)
  async registerTrainer(
    @Body(new ZodValidationPipe(registerTrainerSchema)) body: RegisterTrainerInput,
  ): Promise<TrainerRegistrationResponse> {
    const { acceptedTerms: _accepted, ...command } = body;
    return toTrainerRegistrationResponse(await this.identity.registerTrainer(command));
  }

  /**
   * POST /v1/auth/login — público. Os tokens são provisórios até o FT-10, que também passa o
   * refreshToken da web para cookie HttpOnly.
   */
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body(new ZodValidationPipe(loginSchema)) body: LoginInput): Promise<LoginResult> {
    return this.auth.login(body.email, body.password);
  }
}
