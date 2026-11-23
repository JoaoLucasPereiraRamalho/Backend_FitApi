import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { OpenAPIObject } from '@nestjs/swagger';
import request from 'supertest';
import { buildOpenApiDocument } from '../../src/platform/openapi/index.js';
import { startIdentityApi } from '../http/identity-app.js';

/**
 * Matriz rota × perfil (FT-54, OWASP API Security Top 10: API1 autorização por objeto, API2
 * autenticação, API5 autorização por função). As rotas e os papéis vêm do próprio OpenAPI da
 * API, então toda rota nova entra aqui sem precisar lembrar de incluir.
 */

type Persona = 'anonymous' | 'student' | 'trainer' | 'otherTrainer' | 'loneStudent';
const ROLE: Record<Exclude<Persona, 'anonymous'>, 'STUDENT' | 'TRAINER'> = {
  student: 'STUDENT',
  trainer: 'TRAINER',
  otherTrainer: 'TRAINER',
  loneStudent: 'STUDENT',
};

/** Mudam o estado dos próprios perfis do teste (sessão, vínculo); cobertos nos testes de cada fluxo. */
const SKIPPED = new Set([
  'POST /v1/auth/logout',
  'POST /v1/auth/logout-all',
  'DELETE /v1/me/link',
  'DELETE /v1/students/{studentId}/link',
  'DELETE /v1/me',
]);

const RANDOM_ID = '0193ffff-0000-7000-8000-000000000999';

/**
 * Corpo válido onde a validação do corpo vem antes da posse (o 422 não revela se o recurso
 * existe, mas aqui queremos chegar até a checagem de posse).
 */
const BODIES: Record<string, object> = {
  'POST /v1/conversations/{conversationId}/messages': { messageId: RANDOM_ID, text: 'oi' },
  'POST /v1/conversations/{conversationId}/read': { upToMessageId: RANDOM_ID },
};
const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

interface Operation {
  key: string;
  method: (typeof METHODS)[number];
  path: string;
  isPublic: boolean;
  roles: ('STUDENT' | 'TRAINER')[] | null;
}

function operationsOf(document: OpenAPIObject): Operation[] {
  return Object.entries(document.paths).flatMap(([path, item]) =>
    METHODS.flatMap((method) => {
      const operation = (item as Record<string, Record<string, unknown> | undefined>)[method];
      if (!operation) return [];
      const description = typeof operation.description === 'string' ? operation.description : '';
      const match = /Só para: ([A-Z, ]+)\./.exec(description);
      return [
        {
          key: `${method.toUpperCase()} ${path}`,
          method,
          path,
          isPublic: Array.isArray(operation.security) && operation.security.length === 0,
          roles: match ? (match[1]!.split(', ') as ('STUDENT' | 'TRAINER')[]) : null,
        },
      ];
    }),
  );
}

describe('matriz de autorização (todas as rotas × perfis)', () => {
  let app: NestFastifyApplication;
  let document: OpenAPIObject;
  const tokens = {} as Record<Exclude<Persona, 'anonymous'>, string>;
  let studentId = '';
  let conversationId = '';
  const http = () => request(app.getHttpServer());

  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data.accessToken as string;
  const registerTrainer = async (email: string) => {
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Treinador',
        email,
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    return login(email);
  };
  const registerStudent = async (email: string, inviteToken?: string) => {
    const res = await http()
      .post('/v1/auth/register/student')
      .send({
        name: 'Aluno',
        email,
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        acceptedTerms: true,
        ...(inviteToken ? { inviteToken } : {}),
      })
      .expect(201);
    return { id: res.body.data.userId as string, token: await login(email) };
  };

  beforeAll(async () => {
    ({ app } = await startIdentityApi({ docs: true }));
    document = buildOpenApiDocument(app, '0.0.0-test');
    tokens.trainer = await registerTrainer('a@exemplo.com');
    tokens.otherTrainer = await registerTrainer('b@exemplo.com');
    const invite = await http()
      .post('/v1/invites')
      .set('Authorization', `Bearer ${tokens.trainer}`)
      .send({})
      .expect(201);
    const linked = await registerStudent(
      'aluno@exemplo.com',
      (invite.body.data.url as string).split('/convite/')[1],
    );
    studentId = linked.id;
    tokens.student = linked.token;
    tokens.loneStudent = (await registerStudent('sozinho@exemplo.com')).token;
    const conversations = await http()
      .get('/v1/conversations')
      .set('Authorization', `Bearer ${tokens.student}`)
      .expect(200);
    conversationId = conversations.body.data[0].id as string;
  }, 30_000);

  afterAll(async () => {
    await app?.close();
  });

  const urlOf = (path: string) =>
    path
      .replace('{studentId}', studentId)
      .replace('{conversationId}', conversationId)
      .replace('{weekStart}', '2026-11-16')
      .replace('{badgeKey}', 'FIRST_WORKOUT')
      .replace(/\{[^}]+\}/g, RANDOM_ID);

  const call = async (operation: Operation, persona: Persona): Promise<number> => {
    let req = http()[operation.method](urlOf(operation.path));
    if (persona !== 'anonymous') req = req.set('Authorization', `Bearer ${tokens[persona]}`);
    if (operation.method !== 'get' && operation.method !== 'delete') {
      req = req.send(BODIES[operation.key] ?? {});
    }
    return (await req).status;
  };

  it('cada rota responde ao perfil como o contrato promete', async () => {
    const failures: string[] = [];
    const fail = (key: string, persona: Persona, status: number, rule: string) =>
      failures.push(`${key} [${persona}] → ${status} (esperado ${rule})`);
    const operations = operationsOf(document).filter((op) => !SKIPPED.has(op.key));
    expect(operations.length).toBeGreaterThan(80);

    for (const operation of operations) {
      const anonymous = await call(operation, 'anonymous');
      if (anonymous >= 500) fail(operation.key, 'anonymous', anonymous, '< 500');
      if (operation.isPublic) {
        if (anonymous === 401) fail(operation.key, 'anonymous', anonymous, 'rota pública');
        continue;
      }
      if (anonymous !== 401) fail(operation.key, 'anonymous', anonymous, '401');

      for (const persona of Object.keys(ROLE) as (keyof typeof ROLE)[]) {
        const status = await call(operation, persona);
        const allowed = !operation.roles || operation.roles.includes(ROLE[persona]);
        if (status >= 500) fail(operation.key, persona, status, '< 500');
        if (!allowed && status !== 403) fail(operation.key, persona, status, '403');
        if (allowed && (status === 401 || status === 403)) {
          fail(operation.key, persona, status, 'acesso pelo papel');
        }
        // Posse (API1): o aluno de outro treinador e a conversa de outros são 404, nunca 403.
        const outsider =
          (persona === 'otherTrainer' && operation.path.includes('{studentId}')) ||
          ((persona === 'otherTrainer' || persona === 'loneStudent') &&
            operation.path.includes('{conversationId}'));
        if (allowed && outsider && status !== 404) {
          fail(operation.key, persona, status, '404 por posse');
        }
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);
});
