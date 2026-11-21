import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { OPENAPI_PUBLIC, OPENAPI_ROLES } from '../../shared-kernel/auth/index.js';
import { errorSchema } from '../../shared-kernel/http/index.js';

type Operation = Record<string, unknown> & {
  responses?: Record<string, unknown>;
  parameters?: unknown[];
  requestBody?: unknown;
  security?: unknown[];
  description?: string;
};

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

function addResponse(operation: Operation, status: number, description: string, codes: string[]) {
  operation.responses ??= {};
  operation.responses[String(status)] ??= {
    description,
    content: { 'application/json': { schema: errorSchema(codes as never) } },
  };
}

/**
 * Completa cada operação com o que vale para a API inteira: token exigido salvo @Public(),
 * 401 e 403 nas rotas protegidas, 422 onde há entrada validada, 429 (limite de taxa) e 500.
 */
function addCommonResponses(document: OpenAPIObject): void {
  for (const [path, item] of Object.entries(document.paths)) {
    for (const method of METHODS) {
      const operation = (item as Record<string, Operation | undefined>)[method];
      if (!operation) continue;
      const isPublic = operation[OPENAPI_PUBLIC] === true;
      const roles = operation[OPENAPI_ROLES] as string[] | undefined;
      delete operation[OPENAPI_PUBLIC];
      delete operation[OPENAPI_ROLES];

      if (isPublic) {
        operation.security = [];
      } else {
        operation.security = [{ bearer: [] }];
        addResponse(operation, 401, 'Sem token, token inválido ou vencido', [
          'UNAUTHENTICATED',
          'TOKEN_EXPIRED',
        ]);
      }
      if (roles) {
        operation.description = [operation.description, `Só para: ${roles.join(', ')}.`]
          .filter(Boolean)
          .join('\n\n');
        addResponse(operation, 403, 'Papel sem permissão', ['FORBIDDEN']);
      }
      if (operation.requestBody || (operation.parameters?.length ?? 0) > 0) {
        addResponse(operation, 422, 'Dados inválidos; details lista os campos', [
          'VALIDATION_ERROR',
        ]);
      }
      if (!path.startsWith('/v1/health')) {
        addResponse(operation, 429, 'Limite de requisições; veja Retry-After', ['RATE_LIMITED']);
      }
      addResponse(operation, 500, 'Falha inesperada; use o traceId para suporte', [
        'INTERNAL_ERROR',
      ]);
    }
  }
}

/** Chaves em ordem: o arquivo gerado só muda quando o contrato muda. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sorted((value as Record<string, unknown>)[key])]),
  );
}

export function buildOpenApiDocument(app: INestApplication, version: string): OpenAPIObject {
  const config = new DocumentBuilder()
    .setOpenAPIVersion('3.1.0')
    .setTitle('FitTrack Pro API')
    .setDescription(
      'Contrato derivado das rotas, papéis e schemas Zod da API. Envelopes: `{ data }`, `{ data, page }` ' +
        'e `{ error: { code, message, details?, traceId } }`; o cliente decide pelo `code`.',
    )
    .setVersion(version)
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, 'bearer')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  addCommonResponses(document);
  return sorted(document) as OpenAPIObject;
}

/** Caminho da tela de documentação, só fora de produção. */
export const DOCS_PATH = 'docs';

/** /docs (Swagger UI) e /docs-json, a partir do mesmo documento do arquivo gerado. */
export function setupDocs(app: INestApplication): void {
  const version = packageVersion();
  SwaggerModule.setup(DOCS_PATH, app, () => buildOpenApiDocument(app, version), {
    jsonDocumentUrl: `${DOCS_PATH}-json`,
  });
}

/** Versão do package.json da pasta onde o processo roda (raiz do projeto ou /app no contêiner). */
export function packageVersion(): string {
  try {
    const { version } = JSON.parse(readFileSync(resolve('package.json'), 'utf8')) as {
      version?: string;
    };
    return version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}
