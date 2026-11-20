import { Controller, Get } from '@nestjs/common';
import { Public } from '../../shared-kernel/auth/index.js';
import { PublicConfigService, type PublicConfig } from './public-config.service.js';

@Public()
@Controller('config')
export class ConfigController {
  constructor(private readonly config: PublicConfigService) {}

  /** GET /v1/config — público; parâmetros de system_settings para os clientes. */
  @Get()
  get(): Promise<PublicConfig> {
    return this.config.get();
  }
}
