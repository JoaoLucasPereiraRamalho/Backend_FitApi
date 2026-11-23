import { Body, Controller, Delete, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, type AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiNoContent,
  ApiZodBody,
  ApiZodParam,
  ZodValidationPipe,
} from '../../shared-kernel/http/index.js';
import { DevicesService, type DeviceView } from './devices.service.js';
import {
  deviceIdSchema,
  deviceResponse,
  registerDeviceSchema,
  type RegisterDeviceInput,
} from './schemas/devices.schema.js';

@ApiTags('notifications')
@Controller('me/devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  /** POST /v1/me/devices */
  @ApiOperation({ summary: 'Registra o token de push deste aparelho' })
  @ApiZodBody(registerDeviceSchema)
  @ApiData(201, 'Aparelho registrado', deviceResponse)
  @HttpCode(HttpStatus.CREATED)
  @Post()
  register(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(registerDeviceSchema)) body: RegisterDeviceInput,
  ): Promise<DeviceView> {
    return this.devices.register(user, body);
  }

  /** DELETE /v1/me/devices/:deviceId */
  @ApiOperation({ summary: 'Remove o aparelho (sair da conta ou desligar a push)' })
  @ApiZodParam('deviceId', deviceIdSchema)
  @ApiNoContent('Aparelho removido')
  @ApiErrors('NOT_FOUND')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':deviceId')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('deviceId', new ZodValidationPipe(deviceIdSchema)) deviceId: string,
  ): Promise<void> {
    return this.devices.remove(user, deviceId);
  }
}
