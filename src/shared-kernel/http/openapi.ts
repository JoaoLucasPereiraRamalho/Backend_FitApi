import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiParam, ApiQuery, ApiResponse } from '@nestjs/swagger';
import { z } from 'zod';
import { ERROR_CATALOG, type ErrorCode } from '../errors/index.js';

type JsonSchema = Record<string, unknown>;

/**
 * Schema Zod → JSON Schema 2020-12 (OpenAPI 3.1 aceita direto). `input` descreve o que o
 * cliente manda (campos com padrão ficam opcionais); `output`, o que a API devolve.
 */
export function jsonSchema(schema: z.ZodType, io: 'input' | 'output'): JsonSchema {
  const { $schema: _dialect, ...rest } = z.toJSONSchema(schema, {
    io,
    unrepresentable: 'any',
  }) as JsonSchema;
  return rest;
}

/** Corpo validado por este schema (o mesmo do ZodValidationPipe). */
export const ApiZodBody = (schema: z.ZodType) =>
  ApiBody({ required: true, schema: jsonSchema(schema, 'input') });

/** Cada campo do schema de query vira um parâmetro. */
export function ApiZodQuery(schema: z.ZodType) {
  const object = jsonSchema(schema, 'input') as {
    properties?: Record<string, JsonSchema>;
    required?: string[];
  };
  return applyDecorators(
    ...Object.entries(object.properties ?? {}).map(([name, property]) =>
      ApiQuery({ name, required: object.required?.includes(name) ?? false, schema: property }),
    ),
  );
}

export const ApiZodParam = (name: string, schema: z.ZodType) =>
  ApiParam({ name, required: true, schema: jsonSchema(schema, 'input') });

/** Resposta no envelope `{ data }`. */
export const ApiData = (status: number, description: string, schema: z.ZodType) =>
  ApiResponse({
    status,
    description,
    schema: {
      type: 'object',
      required: ['data'],
      properties: { data: jsonSchema(schema, 'output') },
    },
  });

export const PAGE_INFO_SCHEMA = {
  type: 'object',
  required: ['limit', 'nextCursor', 'hasMore'],
  properties: {
    limit: { type: 'integer' },
    nextCursor: { type: ['string', 'null'], description: 'Opaco; envie em ?cursor=' },
    hasMore: { type: 'boolean' },
  },
};

/** Lista paginada por cursor: `{ data: [...], page }`. */
export const ApiPage = (description: string, item: z.ZodType) =>
  ApiResponse({
    status: 200,
    description,
    schema: {
      type: 'object',
      required: ['data', 'page'],
      properties: {
        data: { type: 'array', items: jsonSchema(item, 'output') },
        page: PAGE_INFO_SCHEMA,
      },
    },
  });

export const ApiNoContent = (description: string) => ApiResponse({ status: 204, description });

/** Formato de erro da API (seção 2), com os códigos possíveis em `code`. */
export function errorSchema(codes: readonly ErrorCode[]): JsonSchema {
  return {
    type: 'object',
    required: ['error'],
    properties: {
      error: {
        type: 'object',
        required: ['code', 'message', 'traceId'],
        properties: {
          code: { type: 'string', enum: [...codes] },
          message: { type: 'string', description: 'Texto para log; a interface usa o code' },
          details: { type: 'array', items: { type: 'object' } },
          traceId: { type: 'string', description: 'Mesmo valor de X-Request-Id' },
        },
      },
    },
  };
}

/** Erros de negócio da rota, agrupados por status HTTP do catálogo. */
export function ApiErrors(...codes: ErrorCode[]) {
  const byStatus = new Map<number, ErrorCode[]>();
  for (const code of codes) {
    const { status } = ERROR_CATALOG[code];
    byStatus.set(status, [...(byStatus.get(status) ?? []), code]);
  }
  return applyDecorators(
    ...[...byStatus].map(([status, group]) =>
      ApiResponse({ status, description: group.join(', '), schema: errorSchema(group) }),
    ),
  );
}
