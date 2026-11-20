import * as Sentry from '@sentry/nestjs';
import type { ErrorReportContext, ErrorReporter } from '../../shared-kernel/errors/index.js';
import type { AppConfig } from '../config/index.js';
import { ALLOWED_HEADERS, scrubEvent } from './scrub-event.js';

// O padrão do SDK coleta cookies, corpo, query, variáveis locais da stack e parâmetros de query
// do banco; tudo isso pode carregar senha, token ou dado de saúde.
const NO_PERSONAL_DATA: NonNullable<Sentry.NodeOptions['dataCollection']> = {
  userInfo: false,
  cookies: false,
  httpHeaders: { allow: ALLOWED_HEADERS },
  httpBodies: [],
  urlQueryParams: false,
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  graphQL: { document: false, variables: false },
};

/** Sem DSN (desenvolvimento e testes): nada sai do processo. */
export class DisabledErrorReporter implements ErrorReporter {
  report(): void {}
}

export class SentryErrorReporter implements ErrorReporter {
  /**
   * Inicia o SDK sem coleta de dados pessoais e sem rastreamento de desempenho
   * (a latência vem dos logs). `transport` só é trocado nos testes.
   */
  static start(
    config: AppConfig,
    transport?: Sentry.NodeOptions['transport'],
  ): SentryErrorReporter {
    Sentry.init({
      dsn: config.errorTracking.dsn,
      environment: config.errorTracking.environment,
      dataCollection: NO_PERSONAL_DATA,
      tracesSampleRate: 0,
      initialScope: { tags: { process: config.processRole } },
      beforeSend: scrubEvent,
      ...(transport ? { transport } : {}),
    });
    return new SentryErrorReporter();
  }

  report(error: unknown, context: ErrorReportContext): void {
    Sentry.withScope((scope) => {
      scope.setTag('requestId', context.requestId);
      if (context.method) scope.setTag('http.method', context.method);
      if (context.route) scope.setTag('http.route', context.route);
      if (context.userId) scope.setUser({ id: context.userId });
      Sentry.captureException(error);
    });
  }

  /** Espera os eventos pendentes saírem antes de o processo terminar. */
  async stop(timeoutMs = 2000): Promise<void> {
    await Sentry.close(timeoutMs);
  }
}
