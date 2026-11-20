import {
  Catch,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
  Optional,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ZodError } from 'zod';
import type { ApiErrorBody } from './api-error-body.js';
import { DomainError } from './domain-error.js';
import { ERROR_REPORTER, type ErrorReporter } from './error-reporter.js';
import type { ErrorCode } from './error-codes.js';

const HTTP_STATUS_TO_CODE: Partial<Record<number, ErrorCode>> = {
  [HttpStatus.BAD_REQUEST]: 'MALFORMED_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHENTICATED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'FILE_TOO_LARGE',
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: 'UNSUPPORTED_MEDIA_TYPE',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'VALIDATION_ERROR',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

interface Converted {
  status: number;
  body: Omit<ApiErrorBody['error'], 'traceId'>;
}

/** Converte qualquer exceção para o formato de erro da API, com o traceId da requisição. */
export function toApiError(exception: unknown): Converted {
  if (exception instanceof DomainError) {
    return {
      status: exception.httpStatus,
      body: { code: exception.code, message: exception.message, details: exception.details },
    };
  }

  if (exception instanceof ZodError) {
    return {
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      body: {
        code: 'VALIDATION_ERROR',
        message: 'Dados inválidos.',
        details: exception.issues.map((issue) => ({
          field: formatPath(issue.path),
          rule: issue.code,
          message: issue.message,
        })),
      },
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const code =
      HTTP_STATUS_TO_CODE[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'MALFORMED_REQUEST');
    return { status, body: { code, message: status >= 500 ? 'Erro interno.' : exception.message } };
  }

  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    body: { code: 'INTERNAL_ERROR', message: 'Erro interno.' },
  };
}

/** `sets[0].reps` a partir de ['sets', 0, 'reps']. */
function formatPath(path: PropertyKey[]): string {
  return path.reduce<string>((acc, key) => {
    if (typeof key === 'number') return `${acc}[${key}]`;
    return acc ? `${acc}.${String(key)}` : String(key);
  }, '');
}

/** O que o filtro lê da requisição do Fastify. */
interface RequestLike {
  id?: unknown;
  method?: string;
  routeOptions?: { url?: string };
  user?: { id?: string };
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    @Optional() @Inject(ERROR_REPORTER) private readonly reporter?: ErrorReporter,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const { status, body } = toApiError(exception);
    const request = http.getRequest<RequestLike>();
    const traceId = typeof request.id === 'string' ? request.id : '';

    // Detalhe de falhas inesperadas vai só para o log e para o serviço de erros, nunca para a resposta.
    if (status >= 500) {
      this.logger.error(exception);
      this.report(exception, traceId, request);
    }

    const payload: ApiErrorBody = { error: { ...body, traceId } };
    if (!payload.error.details?.length) delete payload.error.details;
    this.adapterHost.httpAdapter.reply(http.getResponse(), payload, status);
  }

  private report(exception: unknown, requestId: string, request: RequestLike): void {
    if (!this.reporter) return;
    try {
      this.reporter.report(exception, {
        requestId,
        method: request.method,
        route: request.routeOptions?.url,
        userId: request.user?.id,
      });
    } catch (reportError) {
      // Falha do serviço de erros não pode trocar a resposta 500 do cliente.
      this.logger.warn({ msg: 'falha ao reportar erro', err: reportError });
    }
  }
}
