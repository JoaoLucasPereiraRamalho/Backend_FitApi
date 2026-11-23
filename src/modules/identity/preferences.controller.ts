import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { ApiData, ApiZodBody, ZodValidationPipe } from '../../shared-kernel/http/index.js';
import type { NotificationPreferences } from './notification-preferences.js';
import { PreferencesService } from './preferences.service.js';
import {
  preferencesResponse,
  updatePreferencesSchema,
  type UpdatePreferencesInput,
} from './schemas/preferences.schema.js';

@ApiTags('notifications')
@Controller('me/preferences')
export class PreferencesController {
  constructor(private readonly preferences: PreferencesService) {}

  /** GET /v1/me/preferences */
  @ApiOperation({ summary: 'Categorias de notificação, lembrete de treino e horário silencioso' })
  @ApiData(200, 'Preferências', preferencesResponse)
  @Get()
  get(@CurrentUser() user: AuthenticatedUser): Promise<NotificationPreferences> {
    return this.preferences.get(user);
  }

  /** PATCH /v1/me/preferences */
  @ApiOperation({ summary: 'Altera as preferências enviadas (as demais ficam como estão)' })
  @ApiZodBody(updatePreferencesSchema)
  @ApiData(200, 'Preferências', preferencesResponse)
  @Patch()
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updatePreferencesSchema)) body: UpdatePreferencesInput,
  ): Promise<NotificationPreferences> {
    return this.preferences.update(user, body);
  }
}
