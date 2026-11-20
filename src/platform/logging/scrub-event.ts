import type { Breadcrumb, ErrorEvent } from '@sentry/nestjs';
import { REDACTED_PATHS, REDACTION_CENSOR } from './redaction.js';

/** Mesmos campos que o log nunca mostra (`*.password` → `password`), mais cabeçalhos de credencial. */
const SENSITIVE_KEYS = new Set(
  [
    ...REDACTED_PATHS.filter((path) => path.startsWith('*.')).map((path) => path.slice(2)),
    'authorization',
    'cookie',
    'set-cookie',
    'idempotency-key',
  ].map((key) => key.toLowerCase()),
);

/** Cabeçalhos que ajudam a investigar e não identificam a pessoa. */
export const ALLOWED_HEADERS = [
  'content-type',
  'user-agent',
  'x-request-id',
  'x-client',
  'x-app-version',
];
const ALLOWED_HEADER_SET = new Set(ALLOWED_HEADERS);

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const MAX_DEPTH = 8;

function scrubText(text: string): string {
  return text.replace(EMAIL, REDACTION_CENSOR);
}

function scrubDeep(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (depth >= MAX_DEPTH || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => scrubDeep(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      SENSITIVE_KEYS.has(key.toLowerCase()) ? REDACTION_CENSOR : scrubDeep(item, depth + 1),
    ]),
  );
}

function withoutQuery(url: string): string {
  const index = url.indexOf('?');
  return index === -1 ? url : url.slice(0, index);
}

function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  return {
    ...breadcrumb,
    message: breadcrumb.message === undefined ? undefined : scrubText(breadcrumb.message),
    data:
      breadcrumb.data === undefined
        ? undefined
        : (scrubDeep(breadcrumb.data) as Breadcrumb['data']),
  };
}

/**
 * Remove dados pessoais do evento antes do envio (beforeSend). Do usuário fica só o id; da
 * requisição, método, URL sem query e cabeçalhos da lista. Corpo, cookies, IP e e-mail saem.
 */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  const scrubbed: ErrorEvent = { ...event };

  if (event.user) scrubbed.user = event.user.id === undefined ? {} : { id: event.user.id };

  if (event.request) {
    const headers = Object.fromEntries(
      Object.entries(event.request.headers ?? {}).filter(([name]) =>
        ALLOWED_HEADER_SET.has(name.toLowerCase()),
      ),
    );
    scrubbed.request = {
      method: event.request.method,
      url: event.request.url === undefined ? undefined : withoutQuery(event.request.url),
      headers,
    };
  }

  if (event.message !== undefined) scrubbed.message = scrubText(event.message);
  if (event.exception?.values) {
    scrubbed.exception = {
      ...event.exception,
      values: event.exception.values.map((exception) => ({
        ...exception,
        value: exception.value === undefined ? undefined : scrubText(exception.value),
      })),
    };
  }
  if (event.extra) scrubbed.extra = scrubDeep(event.extra) as ErrorEvent['extra'];
  if (event.contexts) scrubbed.contexts = scrubDeep(event.contexts) as ErrorEvent['contexts'];
  if (event.breadcrumbs) scrubbed.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb);

  return scrubbed;
}
