import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { OpenAPIObject } from '@nestjs/swagger';
import request from 'supertest';
import { DOCS_CONTENT_SECURITY_POLICY } from '../../src/platform/logging/index.js';
import { buildOpenApiDocument } from '../../src/platform/openapi/index.js';
import { startIdentityApi } from './identity-app.js';

type Operation = {
  summary?: string;
  security?: unknown[];
  requestBody?: unknown;
  parameters?: unknown[];
  responses: Record<string, { content?: unknown }>;
};

function operations(document: OpenAPIObject): [string, Operation][] {
  return Object.entries(document.paths).flatMap(([path, item]) =>
    Object.entries(item as Record<string, Operation>).map(
      ([method, operation]) =>
        [`${method.toUpperCase()} ${path}`, operation] as [string, Operation],
    ),
  );
}

const PUBLIC_ROUTES = [
  'GET /v1/config',
  'GET /v1/health',
  'GET /v1/health/ready',
  'GET /v1/health/live',
  'GET /v1/invites/resolve',
  'POST /v1/auth/forgot-password',
  'POST /v1/auth/login',
  'POST /v1/auth/refresh',
  'POST /v1/auth/register/student',
  'POST /v1/auth/register/trainer',
  'POST /v1/auth/resend-verification',
  'POST /v1/auth/reset-password',
  'POST /v1/auth/verify-email',
];

describe('contrato OpenAPI', () => {
  let app: NestFastifyApplication;
  let document: OpenAPIObject;

  beforeAll(async () => {
    ({ app } = await startIdentityApi({ docs: true }));
    document = buildOpenApiDocument(app, '0.0.0-test');
  });

  afterAll(async () => {
    await app?.close();
  });

  it('é OpenAPI 3.1 com todos os endpoints da API', () => {
    expect(document.openapi).toBe('3.1.0');
    expect(
      operations(document)
        .map(([name]) => name)
        .sort(),
    ).toEqual(
      [
        ...PUBLIC_ROUTES,
        'DELETE /v1/auth/sessions/{sessionId}',
        'DELETE /v1/exercises/{exerciseId}',
        'PATCH /v1/exercises/{exerciseId}',
        'POST /v1/exercises',
        'DELETE /v1/invites/{inviteId}',
        'DELETE /v1/me/link',
        'DELETE /v1/students/{studentId}/link',
        'GET /v1/auth/sessions',
        'GET /v1/catalog/equipment',
        'GET /v1/catalog/muscle-groups',
        'GET /v1/exercises',
        'GET /v1/exercises/{exerciseId}',
        'GET /v1/exercises/{exerciseId}/alternatives',
        'PUT /v1/exercises/{exerciseId}/alternatives',
        'GET /v1/files/{fileId}/download-url',
        'GET /v1/invites',
        'GET /v1/mesocycles',
        'GET /v1/notifications',
        'GET /v1/notifications/unread-count',
        'POST /v1/notifications/read',
        'POST /v1/mesocycles',
        'GET /v1/mesocycles/{mesocycleId}',
        'GET /v1/mesocycles/{mesocycleId}/versions',
        'PUT /v1/mesocycles/{mesocycleId}',
        'DELETE /v1/mesocycles/{mesocycleId}',
        'POST /v1/mesocycles/{mesocycleId}/activate',
        'POST /v1/mesocycles/{mesocycleId}/archive',
        'POST /v1/mesocycles/{mesocycleId}/clone',
        'GET /v1/templates',
        'POST /v1/sync/push',
        'GET /v1/sync/pull',
        'GET /v1/sessions/timeline',
        'GET /v1/me/progress',
        'GET /v1/dashboard',
        'GET /v1/students/{studentId}/progress',
        'GET /v1/me/workouts/today',
        'POST /v1/me/devices',
        'POST /v1/me/attachments',
        'GET /v1/me/attachments',
        'DELETE /v1/me/attachments/{attachmentId}',
        'GET /v1/me/attachments/{attachmentId}/download-url',
        'GET /v1/students/{studentId}/attachments',
        'GET /v1/students/{studentId}/attachments/{attachmentId}/download-url',
        'GET /v1/conversations',
        'GET /v1/conversations/{conversationId}/messages',
        'POST /v1/conversations/{conversationId}/messages',
        'POST /v1/conversations/{conversationId}/read',
        'GET /v1/conversations/{conversationId}/messages/{messageId}/attachment-url',
        'GET /v1/me/preferences',
        'PATCH /v1/me/preferences',
        'GET /v1/me',
        'PATCH /v1/me',
        'POST /v1/me/videos',
        'GET /v1/me/videos',
        'GET /v1/me/videos/{videoId}',
        'GET /v1/me/videos/{videoId}/upload',
        'POST /v1/me/videos/{videoId}/complete',
        'DELETE /v1/me/videos/{videoId}',
        'GET /v1/videos',
        'GET /v1/videos/pending-count',
        'GET /v1/videos/{videoId}',
        'POST /v1/videos/{videoId}/review',
        'GET /v1/me/consents',
        'POST /v1/me/consents',
        'DELETE /v1/me/consents/{type}',
        'POST /v1/me/data-export',
        'GET /v1/me/data-export',
        'DELETE /v1/me',
        'GET /v1/me/deletion',
        'DELETE /v1/me/deletion',
        'POST /v1/feedback',
        'DELETE /v1/me/devices/{deviceId}',
        'GET /v1/me/gamification',
        'GET /v1/me/gamification/weeks',
        'GET /v1/me/gamification/weeks/{weekStart}',
        'GET /v1/me/badges',
        'GET /v1/me/badges/{badgeKey}',
        'GET /v1/students/{studentId}/gamification',
        'GET /v1/students/{studentId}/badges',
        'GET /v1/students/{studentId}/gamification/weeks',
        'GET /v1/gamification/portfolio',
        'GET /v1/me/sessions',
        'GET /v1/me/sessions/active',
        'GET /v1/me/sessions/{sessionId}',
        'GET /v1/me/mesocycle/active',
        'GET /v1/me/workouts',
        'GET /v1/me/workouts/{prescribedSessionId}',
        'POST /v1/templates',
        'GET /v1/templates/{templateId}',
        'DELETE /v1/templates/{templateId}',
        'POST /v1/templates/{templateId}/instantiate',
        'GET /v1/me/anamnesis',
        'GET /v1/me/body-measurements',
        'POST /v1/me/body-measurements',
        'DELETE /v1/me/body-measurements/{measurementId}',
        'GET /v1/students/{studentId}/body-measurements',
        'GET /v1/me/privacy/access-log',
        'GET /v1/students/{studentId}/anamnesis',
        'GET /v1/students',
        'GET /v1/students/{studentId}',
        'GET /v1/students/{studentId}/notes',
        'POST /v1/students/{studentId}/notes',
        'PATCH /v1/students/{studentId}/notes/{noteId}',
        'DELETE /v1/students/{studentId}/notes/{noteId}',
        'PUT /v1/me/anamnesis',
        'POST /v1/auth/logout',
        'POST /v1/auth/logout-all',
        'POST /v1/files/uploads',
        'POST /v1/files/{fileId}/complete',
        'POST /v1/invites',
        'POST /v1/invites/accept',
      ].sort(),
    );
  });

  it('toda operação tem resumo, resposta de sucesso com schema no envelope e erro 500', () => {
    for (const [name, operation] of operations(document)) {
      expect(operation.summary, name).toBeTruthy();
      const success = Object.entries(operation.responses).filter(([status]) =>
        status.startsWith('2'),
      );
      expect(success.length, name).toBeGreaterThan(0);
      for (const [status, response] of success) {
        if (status !== '204') expect(response.content, `${name} ${status}`).toBeDefined();
      }
      expect(operation.responses['500'], name).toBeDefined();
    }
  });

  it('rota pública não exige token; as outras exigem Bearer e documentam o 401', () => {
    for (const [name, operation] of operations(document)) {
      if (PUBLIC_ROUTES.includes(name)) {
        expect(operation.security, name).toEqual([]);
      } else {
        expect(operation.security, name).toEqual([{ bearer: [] }]);
        expect(operation.responses['401'], name).toBeDefined();
      }
    }
  });

  it('entrada validada documenta o 422, e rota com papel documenta o 403', () => {
    for (const [name, operation] of operations(document)) {
      if (operation.requestBody || (operation.parameters?.length ?? 0) > 0) {
        expect(operation.responses['422'], name).toBeDefined();
      }
    }
    const [, createInvite] =
      operations(document).find(([name]) => name === 'POST /v1/invites') ?? [];
    expect(createInvite?.responses['403']).toBeDefined();
  });

  it('os erros de negócio aparecem com o código no formato de erro da API', () => {
    const [, accept] =
      operations(document).find(([name]) => name === 'POST /v1/invites/accept') ?? [];
    const conflict = accept?.responses['409'] as
      | {
          content: {
            'application/json': {
              schema: { properties: { error: { properties: { code: { enum: string[] } } } } };
            };
          };
        }
      | undefined;
    expect(
      conflict?.content['application/json'].schema.properties.error.properties.code.enum,
    ).toEqual(['INVITE_USED', 'ALREADY_LINKED']);
  });

  it('fora de produção, /docs e /docs-json respondem, com CSP própria da tela', async () => {
    const json = await request(app.getHttpServer()).get('/docs-json').expect(200);
    expect(json.body.openapi).toBe('3.1.0');

    const page = await request(app.getHttpServer()).get('/docs').redirects(1).expect(200);
    expect(page.headers['content-security-policy']).toBe(DOCS_CONTENT_SECURITY_POLICY);
  });
});
