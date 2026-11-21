import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import { CurrentUser, Public, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { DomainError } from '../../shared-kernel/errors/index.js';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  ApiData,
  ApiErrors,
  ApiNoContent,
  ApiZodBody,
  ApiZodParam,
  ZodValidationPipe,
} from '../../shared-kernel/http/index.js';
import {
  activeSessionResponse,
  loginResponse,
  tokensResponse,
  trainerRegistrationResponse,
} from './schemas/responses.schema.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config/index.js';
import {
  EmailSendingRateLimit,
  LinkUseRateLimit,
  LoginRateLimit,
} from '../../platform/rate-limit/index.js';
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
import { clearedRefreshCookie, readRefreshCookie, refreshCookie } from './refresh-cookie.js';
import { CsrfRejectedError } from './identity.errors.js';
import { sessionIdSchema } from './schemas/session-id.schema.js';
import { SESSION_IDLE_TTL_MS, SessionsService, type ActiveSession } from './sessions.service.js';
import type { IssuedTokens, SessionContext } from './token-issuer.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly identity: IdentityService,
    private readonly auth: AuthService,
    private readonly account: AccountService,
    private readonly sessions: SessionsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** POST /v1/auth/register/trainer — público. Tokens de sessão chegam no FT-10. */
  @Public()
  @EmailSendingRateLimit()
  @ApiOperation({ summary: 'Cadastro de treinador (com CREF)' })
  @ApiZodBody(registerTrainerSchema)
  @ApiData(201, 'Usuário criado; o link de verificação vai por e-mail', trainerRegistrationResponse)
  @ApiErrors('EMAIL_ALREADY_EXISTS')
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
  @LoginRateLimit()
  @ApiOperation({ summary: 'Login com e-mail e senha; abre uma sessão' })
  @ApiHeader({ name: 'X-Client', required: false, schema: { enum: ['web', 'mobile'] } })
  @ApiZodBody(loginSchema)
  @ApiData(200, 'Tokens e usuário; na web o refresh vai no cookie ft_refresh', loginResponse)
  @ApiErrors('INVALID_CREDENTIALS', 'ACCOUNT_LOCKED')
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Headers('x-client') client: string | undefined,
    @Headers('user-agent') userAgent: string | undefined,
    @Res({ passthrough: true }) reply: CookieReply,
  ): Promise<LoginResult | Omit<LoginResult, 'refreshToken'>> {
    const context = sessionContext(client, userAgent);
    const result = await this.auth.login(body.email, body.password, context);
    if (context.client !== 'WEB') return result;
    const { refreshToken, ...rest } = result;
    reply.header('set-cookie', refreshCookie(refreshToken, WEB_COOKIE_MAX_AGE));
    return rest;
  }

  /** POST /v1/auth/verify-email — 204; link inválido, vencido ou usado: 410 LINK_TOKEN_INVALID. */
  @Public()
  @LinkUseRateLimit()
  @ApiOperation({ summary: 'Confirma o e-mail com o token do link' })
  @ApiZodBody(verifyEmailSchema)
  @ApiNoContent('E-mail confirmado')
  @ApiErrors('LINK_TOKEN_INVALID')
  @Post('verify-email')
  @HttpCode(HttpStatus.NO_CONTENT)
  async verifyEmail(@Body(new ZodValidationPipe(verifyEmailSchema)) body: VerifyEmailInput) {
    await this.account.verifyEmail(body.token);
  }

  /** POST /v1/auth/resend-verification — sempre 204, para não revelar se a conta existe. */
  @Public()
  @EmailSendingRateLimit()
  @ApiOperation({ summary: 'Reenvia o link de verificação (sempre 204)' })
  @ApiZodBody(emailOnlySchema)
  @ApiNoContent('Responde igual exista ou não a conta')
  @Post('resend-verification')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resendVerification(@Body(new ZodValidationPipe(emailOnlySchema)) body: EmailOnlyInput) {
    await this.account.resendEmailVerification(body.email);
  }

  /** POST /v1/auth/forgot-password — sempre 204, para não revelar se a conta existe. */
  @Public()
  @EmailSendingRateLimit()
  @ApiOperation({ summary: 'Envia link de redefinição de senha (sempre 204)' })
  @ApiZodBody(emailOnlySchema)
  @ApiNoContent('Responde igual exista ou não a conta')
  @Post('forgot-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async forgotPassword(@Body(new ZodValidationPipe(emailOnlySchema)) body: EmailOnlyInput) {
    await this.account.requestPasswordReset(body.email);
  }

  /** POST /v1/auth/reset-password — 204 e todas as sessões encerradas. */
  @Public()
  @LinkUseRateLimit()
  @ApiOperation({ summary: 'Redefine a senha com o token do link; encerra todas as sessões' })
  @ApiZodBody(resetPasswordSchema)
  @ApiNoContent('Senha trocada')
  @ApiErrors('LINK_TOKEN_INVALID')
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  async resetPassword(@Body(new ZodValidationPipe(resetPasswordSchema)) body: ResetPasswordInput) {
    await this.account.resetPassword(body.token, body.password);
  }

  /** POST /v1/auth/refresh — troca o refresh por um par novo (rotação). */
  @Public()
  @ApiOperation({
    summary: 'Troca o refresh por um par novo (rotação)',
    description:
      'Mobile: refreshToken no corpo. Web: corpo vazio, cookie ft_refresh e cabeçalho ' +
      'X-CSRF-Protection: 1 (403 sem ele ou com outra origem).',
  })
  @ApiHeader({ name: 'X-CSRF-Protection', required: false, description: '1, na web' })
  @ApiZodBody(refreshSchema)
  @ApiData(200, 'Par novo; na web o refresh vai no cookie', tokensResponse)
  @ApiErrors('UNAUTHENTICATED', 'REFRESH_REUSED', 'FORBIDDEN')
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body(new ZodValidationPipe(refreshSchema)) body: RefreshInput,
    @Headers() headers: Record<string, string | undefined>,
    @Res({ passthrough: true }) reply: CookieReply,
  ): Promise<IssuedTokens | Omit<IssuedTokens, 'refreshToken'>> {
    if (body.refreshToken) return this.sessions.refresh(body.refreshToken);

    this.assertSameSiteRequest(headers);
    const token = readRefreshCookie(headers.cookie);
    try {
      if (!token) throw new UnauthenticatedRefreshError();
      const { refreshToken, ...rest } = await this.sessions.refresh(token);
      reply.header('set-cookie', refreshCookie(refreshToken, WEB_COOKIE_MAX_AGE));
      return rest;
    } catch (error) {
      // Refresh recusado na web: o cookie não serve mais e sai junto com o erro.
      if (error instanceof DomainError) reply.header('set-cookie', clearedRefreshCookie());
      throw error;
    }
  }

  /** POST /v1/auth/logout — encerra a sessão do access token usado. */
  @ApiOperation({ summary: 'Encerra a sessão atual' })
  @ApiNoContent('Sessão encerrada; na web o cookie é apagado')
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) reply: CookieReply,
  ): Promise<void> {
    await this.sessions.logout(user);
    reply.header('set-cookie', clearedRefreshCookie());
  }

  /** POST /v1/auth/logout-all — encerra todas as sessões do usuário, inclusive a atual. */
  @ApiOperation({ summary: 'Encerra todas as sessões do usuário' })
  @ApiNoContent('Sessões encerradas')
  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) reply: CookieReply,
  ): Promise<void> {
    await this.sessions.logoutAll(user);
    reply.header('set-cookie', clearedRefreshCookie());
  }

  /** GET /v1/auth/sessions — sessões abertas do usuário, marcando a atual. */
  @ApiOperation({ summary: 'Sessões de login abertas, com a atual marcada' })
  @ApiData(200, 'Sessões, a usada mais recentemente primeiro', z.array(activeSessionResponse))
  @Get('sessions')
  listSessions(@CurrentUser() user: AuthenticatedUser): Promise<ActiveSession[]> {
    return this.sessions.listActive(user);
  }

  /** DELETE /v1/auth/sessions/:sessionId — encerra uma sessão do próprio usuário. */
  @ApiOperation({ summary: 'Encerra uma sessão do próprio usuário' })
  @ApiZodParam('sessionId', sessionIdSchema)
  @ApiNoContent('Sessão encerrada')
  @ApiErrors('NOT_FOUND')
  @Delete('sessions/:sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('sessionId', new ZodValidationPipe(sessionIdSchema)) sessionId: string,
  ): Promise<void> {
    await this.sessions.revoke(user, sessionId);
  }

  /**
   * Proteção contra CSRF do refresh por cookie: exige um cabeçalho próprio, que outro site não
   * consegue mandar sem passar pelo preflight do CORS, e, quando o navegador informa a origem,
   * que ela seja a do painel.
   */
  private assertSameSiteRequest(headers: Record<string, string | undefined>): void {
    if (headers['x-csrf-protection'] !== '1') throw new CsrfRejectedError();
    const origin = headers.origin;
    if (origin && origin !== new URL(this.config.webAppUrl).origin) throw new CsrfRejectedError();
  }
}

const USER_AGENT_MAX = 256;
const WEB_COOKIE_MAX_AGE = SESSION_IDLE_TTL_MS.WEB / 1000;

/** O suficiente da resposta do Fastify para escrever o Set-Cookie. */
interface CookieReply {
  header(name: string, value: string): unknown;
}

class UnauthenticatedRefreshError extends DomainError {
  constructor() {
    super('UNAUTHENTICATED', 'Sessão ausente; entre de novo.');
  }
}

function sessionContext(client: string | undefined, userAgent: string | undefined): SessionContext {
  return {
    client: client?.toLowerCase() === 'web' ? 'WEB' : 'MOBILE',
    userAgent: userAgent ? userAgent.slice(0, USER_AGENT_MAX) : null,
  };
}
