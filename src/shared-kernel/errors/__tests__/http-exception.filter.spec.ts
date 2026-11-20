import { BadRequestException, NotFoundException, type ArgumentsHost } from '@nestjs/common';
import type { HttpAdapterHost } from '@nestjs/core';
import { z } from 'zod';
import { DomainError, NotFoundError } from '../domain-error.js';
import type { ErrorReporter } from '../error-reporter.js';
import { HttpExceptionFilter, toApiError } from '../http-exception.filter.js';

class ActiveSessionExists extends DomainError {
  constructor() {
    super('ACTIVE_SESSION_EXISTS', 'Já existe uma sessão ativa.');
  }
}

describe('toApiError', () => {
  it('usa o código e o status do catálogo para DomainError', () => {
    const error = new ActiveSessionExists();
    expect(error.kind).toBe('CONFLICT');
    expect(error.name).toBe('ActiveSessionExists');
    expect(toApiError(error)).toEqual({
      status: 409,
      body: {
        code: 'ACTIVE_SESSION_EXISTS',
        message: 'Já existe uma sessão ativa.',
        details: undefined,
      },
    });
  });

  it('mantém details do erro (ex.: EXERCISE_IN_USE)', () => {
    const details = [{ mesocycleId: 'm1', mesocycleName: 'Hipertrofia', studentName: 'Carlos' }];
    const { status, body } = toApiError(new DomainError('EXERCISE_IN_USE', 'Em uso.', details));
    expect(status).toBe(409);
    expect(body.details).toEqual(details);
  });

  it('converte ZodError em 422 VALIDATION_ERROR com o caminho do campo', () => {
    const schema = z.object({ sets: z.array(z.object({ reps: z.number().max(100) })) });
    const result = schema.safeParse({ sets: [{ reps: 101 }] });
    if (result.success) throw new Error('deveria falhar');
    const { status, body } = toApiError(result.error);
    expect(status).toBe(422);
    expect(body.code).toBe('VALIDATION_ERROR');
    expect(body.details).toEqual([
      expect.objectContaining({ field: 'sets[0].reps', rule: 'too_big' }),
    ]);
  });

  it('mapeia exceções HTTP do Nest para códigos do catálogo', () => {
    expect(toApiError(new NotFoundException()).body.code).toBe('NOT_FOUND');
    expect(toApiError(new BadRequestException()).body.code).toBe('MALFORMED_REQUEST');
  });

  it('esconde o detalhe de falhas inesperadas', () => {
    expect(toApiError(new Error('senha do banco: 123'))).toEqual({
      status: 500,
      body: { code: 'INTERNAL_ERROR', message: 'Erro interno.' },
    });
  });
});

describe('HttpExceptionFilter', () => {
  const response = { kind: 'resposta' };

  function run(exception: unknown, request: object, reporter?: ErrorReporter) {
    const reply = vi.fn();
    const adapterHost = { httpAdapter: { reply } } as unknown as HttpAdapterHost;
    const host = {
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
    } as unknown as ArgumentsHost;
    new HttpExceptionFilter(adapterHost, reporter).catch(exception, host);
    return reply;
  }

  it('reporta falha inesperada com requestId, método e padrão da rota', () => {
    const reporter = { report: vi.fn() };
    const failure = new Error('banco caiu');
    run(
      failure,
      {
        id: 'req-12345678',
        method: 'POST',
        url: '/v1/invites/segredo/accept',
        routeOptions: { url: '/v1/invites/:token/accept' },
        user: { id: 'u-1' },
      },
      reporter,
    );
    expect(reporter.report).toHaveBeenCalledWith(failure, {
      requestId: 'req-12345678',
      method: 'POST',
      route: '/v1/invites/:token/accept',
      userId: 'u-1',
    });
  });

  it('não reporta erro esperado (4xx)', () => {
    const reporter = { report: vi.fn() };
    run(new NotFoundError(), { id: 'req-12345678' }, reporter);
    run(new BadRequestException(), { id: 'req-12345678' }, reporter);
    expect(reporter.report).not.toHaveBeenCalled();
  });

  it('mantém a resposta 500 mesmo se o serviço de erros falhar', () => {
    const reporter = {
      report: vi.fn(() => {
        throw new Error('sentry fora');
      }),
    };
    const reply = run(new Error('x'), { id: 'req-12345678' }, reporter);
    expect(reply).toHaveBeenCalledWith(
      response,
      { error: { code: 'INTERNAL_ERROR', message: 'Erro interno.', traceId: 'req-12345678' } },
      500,
    );
  });

  it('responde no formato de erro da API com traceId e sem details vazio', () => {
    const reply = run(new NotFoundError(), { id: 'req-12345678' });
    expect(reply).toHaveBeenCalledWith(
      response,
      { error: { code: 'NOT_FOUND', message: 'Recurso não encontrado.', traceId: 'req-12345678' } },
      404,
    );
  });
});
