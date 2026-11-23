import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { ApiData, ApiZodBody, ZodValidationPipe } from '../../shared-kernel/http/index.js';
import type { ProfileView } from './identity.mapper.js';
import { ProfileService } from './profile.service.js';
import {
  profileResponse,
  updateProfileSchema,
  type UpdateProfileInput,
} from './schemas/profile.schema.js';

@ApiTags('identity')
@Controller('me')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  /** GET /v1/me */
  @ApiOperation({ summary: 'Usuário atual com perfil e estado do vínculo' })
  @ApiData(200, 'Usuário atual', profileResponse)
  @Get()
  get(@CurrentUser() user: AuthenticatedUser): Promise<ProfileView> {
    return this.profile.get(user);
  }

  /** PATCH /v1/me */
  @ApiOperation({ summary: 'Atualiza nome, fuso e unidade de carga (só o que vier)' })
  @ApiZodBody(updateProfileSchema)
  @ApiData(200, 'Usuário atual', profileResponse)
  @Patch()
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: UpdateProfileInput,
  ): Promise<ProfileView> {
    return this.profile.update(user, body);
  }
}
