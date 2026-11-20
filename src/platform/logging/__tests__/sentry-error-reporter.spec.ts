import * as Sentry from '@sentry/nestjs';
import type { AppConfig } from '../../config/index.js';
import { SentryErrorReporter } from '../sentry-error-reporter.js';

const config: AppConfig = {
  processRole: 'api',
  nodeEnv: 'production',
  port: 3000,
  logLevel: 'fatal',
  databaseUrl: 'postgresql://localhost/fittrack_test',
  errorTracking: {
    dsn: 'https://public@o1.ingest.example.com/1',
    environment: 'staging',
    testRouteEnabled: false,
  },
};

interface SentEvent {
  environment?: string;
  tags?: Record<string, string>;
  user?: Record<string, unknown>;
  exception?: { values?: { type?: string; value?: string }[] };
}

describe('SentryErrorReporter', () => {
  const events: SentEvent[] = [];
  let reporter: SentryErrorReporter;

  // Transporte que guarda o envelope em vez de enviá-lo pela rede.
  const transport: Sentry.NodeOptions['transport'] = (options) =>
    Sentry.createTransport(options, (request) => {
      const body =
        typeof request.body === 'string' ? request.body : new TextDecoder().decode(request.body);
      const lines = body.split('\n');
      lines.forEach((line, index) => {
        if (line.includes('"type":"event"'))
          events.push(JSON.parse(lines[index + 1] ?? '{}') as SentEvent);
      });
      return Promise.resolve({ statusCode: 200 });
    });

  beforeAll(() => {
    reporter = SentryErrorReporter.start(config, transport);
  });

  afterAll(async () => {
    await reporter.stop();
  });

  it('envia o erro com requestId, rota e só o id do usuário, sem e-mail', async () => {
    reporter.report(new Error('Unique constraint: ana@example.com'), {
      requestId: 'req-12345678',
      method: 'POST',
      route: '/v1/invites/:token/accept',
      userId: 'u-1',
    });
    await Sentry.flush(2000);

    expect(events).toHaveLength(1);
    const [event] = events;
    expect(event?.environment).toBe('staging');
    expect(event?.tags).toMatchObject({
      requestId: 'req-12345678',
      'http.method': 'POST',
      'http.route': '/v1/invites/:token/accept',
      process: 'api',
    });
    expect(event?.user).toEqual({ id: 'u-1' });
    expect(event?.exception?.values?.[0]).toMatchObject({
      type: 'Error',
      value: 'Unique constraint: [REDACTED]',
    });
  });
});
