import { Controller, Get } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { AccessTokens } from '../../src/modules/identity/access-tokens.js';
import {
  CurrentUser,
  Public,
  Roles,
  type AuthenticatedUser,
} from '../../src/shared-kernel/auth/index.js';
import type { Role } from '../../src/shared-kernel/types/index.js';
import { startIdentityApi } from './identity-app.js';

@Controller('test-roles')
class RolesTestController {
  @Roles('TRAINER')
  @Get('trainer')
  trainerOnly(@CurrentUser() user: AuthenticatedUser) {
    return { role: user.role };
  }

  @Roles('TRAINER', 'STUDENT')
  @Get('both')
  both() {
    return { ok: true };
  }

  @Get('any')
  anyLoggedIn() {
    return { ok: true };
  }

  @Public()
  @Get('public')
  open() {
    return { ok: true };
  }
}

/** Papel no nível da classe vale para todas as rotas dela. */
@Roles('STUDENT')
@Controller('test-student-area')
class StudentAreaController {
  @Get()
  home() {
    return { ok: true };
  }
}

describe('autorização por papel (HTTP)', () => {
  let app: NestFastifyApplication;
  const tokens = {} as Record<Role, string>;
  const http = () => request(app.getHttpServer());
  const as = (role: Role, path: string) =>
    http().get(path).set('Authorization', `Bearer ${tokens[role]}`);

  beforeAll(async () => {
    ({ app } = await startIdentityApi({
      controllers: [RolesTestController, StudentAreaController],
    }));
    const accessTokens = app.get(AccessTokens);
    for (const role of ['TRAINER', 'STUDENT'] as const) {
      tokens[role] = (
        await accessTokens.sign({
          id: '0193a1b2-0000-7000-8000-000000000001',
          role,
          sessionId: '0193a1b2-0000-7000-8000-0000000000aa',
        })
      ).token;
    }
  });

  afterAll(async () => {
    await app?.close();
  });

  it('rota de treinador responde 403 FORBIDDEN para aluno e 200 para treinador', async () => {
    const student = await as('STUDENT', '/v1/test-roles/trainer').expect(403);
    expect(student.body.error).toMatchObject({ code: 'FORBIDDEN' });

    const trainer = await as('TRAINER', '/v1/test-roles/trainer').expect(200);
    expect(trainer.body.data).toEqual({ role: 'TRAINER' });
  });

  it('sem token responde 401 antes de olhar o papel', async () => {
    const res = await http().get('/v1/test-roles/trainer').expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('aceita qualquer um dos papéis listados, e rota sem @Roles aceita qualquer logado', async () => {
    await as('STUDENT', '/v1/test-roles/both').expect(200);
    await as('TRAINER', '/v1/test-roles/both').expect(200);
    await as('STUDENT', '/v1/test-roles/any').expect(200);
    await http().get('/v1/test-roles/any').expect(401);
  });

  it('rota pública abre sem token', async () => {
    await http().get('/v1/test-roles/public').expect(200);
  });

  it('@Roles na classe vale para todas as rotas dela', async () => {
    await as('TRAINER', '/v1/test-student-area').expect(403);
    await as('STUDENT', '/v1/test-student-area').expect(200);
  });
});
