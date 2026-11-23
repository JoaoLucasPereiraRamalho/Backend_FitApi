import { Body, Controller, Delete, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { LoginRateLimit } from '../../platform/rate-limit/index.js';
import { CurrentUser, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiNoContent,
  ApiZodBody,
  ZodValidationPipe,
} from '../../shared-kernel/http/index.js';
import { AccountDeletionService, type AccountDeletionView } from './account-deletion.service.js';
import {
  accountDeletionResponse,
  deleteAccountSchema,
  type DeleteAccountInput,
} from './schemas/account-deletion.schema.js';

@ApiTags('privacy')
@Controller('me')
export class AccountDeletionController {
  constructor(private readonly deletion: AccountDeletionService) {}

  /** DELETE /v1/me */
  @ApiOperation({
    summary: 'Pede a exclusão da conta (LGPD); encerra as sessões e apaga depois do prazo',
  })
  @ApiZodBody(deleteAccountSchema)
  @ApiData(202, 'Exclusão agendada', accountDeletionResponse)
  @LoginRateLimit()
  @HttpCode(HttpStatus.ACCEPTED)
  @Delete()
  schedule(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(deleteAccountSchema)) body: DeleteAccountInput,
  ): Promise<AccountDeletionView> {
    return this.deletion.schedule(user, body);
  }

  /** GET /v1/me/deletion */
  @ApiOperation({ summary: 'Exclusão agendada da conta, se houver' })
  @ApiData(200, 'Exclusão agendada (null se não houver)', accountDeletionResponse)
  @Get('deletion')
  status(@CurrentUser() user: AuthenticatedUser): Promise<AccountDeletionView | null> {
    return this.deletion.status(user);
  }

  /** DELETE /v1/me/deletion */
  @ApiOperation({ summary: 'Cancela a exclusão dentro do prazo de arrependimento' })
  @ApiNoContent('Exclusão cancelada (ou não havia)')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete('deletion')
  cancel(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    return this.deletion.cancel(user);
  }
}
