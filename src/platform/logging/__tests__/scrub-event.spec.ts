import type { ErrorEvent } from '@sentry/nestjs';
import { scrubEvent } from '../scrub-event.js';

const baseEvent = (overrides: Partial<ErrorEvent>): ErrorEvent => ({
  type: undefined,
  ...overrides,
});

describe('scrubEvent', () => {
  it('mantém só o id do usuário', () => {
    const event = scrubEvent(
      baseEvent({ user: { id: 'u-1', email: 'ana@example.com', ip_address: '10.0.0.1' } }),
    );
    expect(event.user).toEqual({ id: 'u-1' });
  });

  it('tira corpo, cookies, query e cabeçalhos fora da lista da requisição', () => {
    const event = scrubEvent(
      baseEvent({
        request: {
          method: 'POST',
          url: 'https://api.fittrack.app/v1/auth/login?email=ana@example.com',
          query_string: 'email=ana@example.com',
          cookies: { session: 'abc' },
          data: { email: 'ana@example.com', password: 'segredo123' },
          headers: {
            authorization: 'Bearer token',
            cookie: 'session=abc',
            'X-Request-Id': 'req-12345678',
            'user-agent': 'okhttp/4',
          },
        },
      }),
    );
    expect(event.request).toEqual({
      method: 'POST',
      url: 'https://api.fittrack.app/v1/auth/login',
      headers: { 'X-Request-Id': 'req-12345678', 'user-agent': 'okhttp/4' },
    });
  });

  it('redige campos sensíveis em extra, contexts e breadcrumbs, em qualquer nível', () => {
    const event = scrubEvent(
      baseEvent({
        extra: { body: { sets: [{ reps: 10 }], refreshToken: 'r', anamnesis: { notas: 'x' } } },
        contexts: { dados: { weightKg: 80 } },
        breadcrumbs: [
          { message: 'login de ana@example.com', data: { password: 'p', route: '/v1' } },
        ],
      }),
    );
    expect(event.extra).toEqual({
      body: { sets: [{ reps: 10 }], refreshToken: '[REDACTED]', anamnesis: '[REDACTED]' },
    });
    expect(event.contexts).toEqual({ dados: { weightKg: '[REDACTED]' } });
    expect(event.breadcrumbs).toEqual([
      { message: 'login de [REDACTED]', data: { password: '[REDACTED]', route: '/v1' } },
    ]);
  });

  it('tira e-mail da mensagem e do texto da exceção', () => {
    const event = scrubEvent(
      baseEvent({
        message: 'falhou para ana@example.com',
        exception: { values: [{ type: 'Error', value: 'Unique constraint: bia@example.com' }] },
      }),
    );
    expect(event.message).toBe('falhou para [REDACTED]');
    expect(event.exception?.values?.[0]?.value).toBe('Unique constraint: [REDACTED]');
  });
});
