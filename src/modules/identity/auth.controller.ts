import { Body, Controller, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { CurrentUser, Public, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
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
import { refreshSchema, type RefreshInput } from './schemas/refresh.schema.js';
import { SessionsService } from './sessions.service.js';
import type { IssuedTokens, SessionContext } from './token-issuer.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly identity: IdentityService,
    private readonly auth: AuthService,
    private readonly account: AccountService,
    private readonly sessions: SessionsService,
  ) {}

  /** POST /v1/auth/register/trainer — público. Tokens de sessão chegam no FT-10. */
  @Public()
  @Post('register/trainer')
  @HttpCode(HttpStatus.CREATED)
  async registerTrainer(
    @Body(new ZodValidationPipe(registerTrainerSchema)) body: RegisterTrainerInput,
  ): Promise<TrainerRegistrationResponse> {
    const { acceptedTerms: _accepted, ...command } = body;
    return toTrainerRegistrationResponse(await this.identity.registerTrainer(command));
  }

  /**
   * POST /v1/auth/login — público. Abre uma sessão de login; `X-Client: web` dá à sessão o
   * prazo de inatividade da web (12 h).
   */
  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Headers('x-client') client: string | undefined,
    @Headers('user-agent') userAgent: string | undefined,
  ): Promise<LoginResult> {
    return this.auth.login(body.email, body.password, sessionContext(client, userAgent));
  }

  /** POST /v1/auth/verify-email — 204; link inválido, vencido ou usado: 410 LINK_TOKEN_INVALID. */
  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.NO_CONTENT)
  async verifyEmail(@Body(new ZodValidationPipe(verifyEmailSchema)) body: VerifyEmailInput) {
    await this.account.verifyEmail(body.token);
  }

  /** POST /v1/auth/resend-verification — sempre 204, para não revelar se a conta existe. */
  @Public()
  @Post('resend-verification')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resendVerification(@Body(new ZodValidationPipe(emailOnlySchema)) body: EmailOnlyInput) {
    await this.account.resendEmailVerification(body.email);
  }

  /** POST /v1/auth/forgot-password — sempre 204, para não revelar se a conta existe. */
  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async forgotPassword(@Body(new ZodValidationPipe(emailOnlySchema)) body: EmailOnlyInput) {
    await this.account.requestPasswordReset(body.email);
  }

  /** POST /v1/auth/reset-password — 204 e todas as sessões encerradas. */
  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resetPassword(@Body(new ZodValidationPipe(resetPasswordSchema)) body: ResetPasswordInput) {
    await this.account.resetPassword(body.token, body.password);
  }

  /** POST /v1/auth/refresh — troca o refresh por um par novo (rotação). */
  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Body(new ZodValidationPipe(refreshSchema)) body: RefreshInput): Promise<IssuedTokens> {
    return this.sessions.refresh(body.refreshToken);
  }

  /** POST /v1/auth/logout — encerra a sessão do access token usado. */
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.sessions.logout(user);
  }

  /** POST /v1/auth/logout-all — encerra todas as sessões do usuário, inclusive a atual. */
  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.sessions.logoutAll(user);
  }
}

const USER_AGENT_MAX = 256;

function sessionContext(client: string | undefined, userAgent: string | undefined): SessionContext {
  return {
    client: client?.toLowerCase() === 'web' ? 'WEB' : 'MOBILE',
    userAgent: userAgent ? userAgent.slice(0, USER_AGENT_MAX) : null,
  };
}
