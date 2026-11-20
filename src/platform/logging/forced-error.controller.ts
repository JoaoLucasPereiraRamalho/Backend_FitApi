import { Controller, Get, Inject, NotFoundException } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/index.js';

export class ForcedError extends Error {
  constructor() {
    super('Erro forçado para testar o rastreamento de erros.');
    this.name = 'ForcedError';
  }
}

/**
 * GET /v1/health/error — lança um erro de propósito para conferir que ele chega ao serviço de
 * erros com o requestId. Fica em 404 a menos que ERROR_TRACKING_TEST_ROUTE=true.
 */
@Controller('health')
export class ForcedErrorController {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  @Get('error')
  fail(): never {
    if (!this.config.errorTracking.testRouteEnabled) throw new NotFoundException();
    throw new ForcedError();
  }
}
