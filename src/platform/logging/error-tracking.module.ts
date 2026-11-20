import { Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ERROR_REPORTER, type ErrorReporter } from '../../shared-kernel/errors/index.js';
import { APP_CONFIG, type AppConfig } from '../config/index.js';
import { ForcedErrorController } from './forced-error.controller.js';
import { DisabledErrorReporter, SentryErrorReporter } from './sentry-error-reporter.js';

/** Rastreamento de erros (Sentry). O filtro HTTP global reporta os 5xx pela porta ERROR_REPORTER. */
@Module({
  controllers: [ForcedErrorController],
  providers: [
    {
      provide: ERROR_REPORTER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): ErrorReporter =>
        config.errorTracking.dsn ? SentryErrorReporter.start(config) : new DisabledErrorReporter(),
    },
  ],
  exports: [ERROR_REPORTER],
})
export class ErrorTrackingModule implements OnApplicationShutdown {
  constructor(@Inject(ERROR_REPORTER) private readonly reporter: ErrorReporter) {}

  async onApplicationShutdown(): Promise<void> {
    if (this.reporter instanceof SentryErrorReporter) await this.reporter.stop();
  }
}
