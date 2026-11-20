import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Public } from '../../shared-kernel/auth/index.js';
import { ZodValidationPipe } from '../../shared-kernel/http/index.js';
import { AccountService } from './account.service.js';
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
import {
  emailOnlySchema,
  resetPasswordSchema,
  verifyEmailSchema,
  type EmailOnlyInput,
  type ResetPasswordInput,
  type VerifyEmailInput,
} from './schemas/account.schema.js';
import { loginSchema, type LoginInput } from './schemas/login.schema.js';

@Public()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly identity: IdentityService,
    private readonly auth: AuthService,
    private readonly account: AccountService,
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

  /** POST /v1/auth/verify-email — 204; link inválido, vencido ou usado: 410 LINK_TOKEN_INVALID. */
  @Post('verify-email')
  @HttpCode(HttpStatus.NO_CONTENT)
  async verifyEmail(@Body(new ZodValidationPipe(verifyEmailSchema)) body: VerifyEmailInput) {
    await this.account.verifyEmail(body.token);
  }

  /** POST /v1/auth/resend-verification — sempre 204, para não revelar se a conta existe. */
  @Post('resend-verification')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resendVerification(@Body(new ZodValidationPipe(emailOnlySchema)) body: EmailOnlyInput) {
    await this.account.resendEmailVerification(body.email);
  }

  /** POST /v1/auth/forgot-password — sempre 204, para não revelar se a conta existe. */
  @Post('forgot-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async forgotPassword(@Body(new ZodValidationPipe(emailOnlySchema)) body: EmailOnlyInput) {
    await this.account.requestPasswordReset(body.email);
  }

  /** POST /v1/auth/reset-password — 204 e todas as sessões encerradas. */
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resetPassword(@Body(new ZodValidationPipe(resetPasswordSchema)) body: ResetPasswordInput) {
    await this.account.resetPassword(body.token, body.password);
  }
}
