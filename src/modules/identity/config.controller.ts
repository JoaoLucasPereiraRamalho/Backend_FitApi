import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../shared-kernel/auth/index.js';
import { ApiData } from '../../shared-kernel/http/index.js';
import {
  PublicConfigService,
  publicConfigResponse,
  type PublicConfig,
} from './public-config.service.js';

@Public()
@ApiTags('config')
@Controller('config')
export class ConfigController {
  constructor(private readonly config: PublicConfigService) {}

  /** GET /v1/config — público; parâmetros de system_settings para os clientes. */
  @ApiOperation({ summary: 'Parâmetros públicos (meta semanal, limiares, versão mínima)' })
  @ApiData(200, 'Valores de system_settings', publicConfigResponse)
  @Get()
  get(): Promise<PublicConfig> {
    return this.config.get();
  }
}
