import { Controller, Get } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { ConsentsRepository } from '../../src/modules/identity/consents.repository.js';
import { LoginSessionsRepository } from '../../src/modules/identity/login-sessions.repository.js';
import { RefreshTokensRepository } from '../../src/modules/identity/refresh-tokens.repository.js';
import { SystemSettingsRepository } from '../../src/modules/identity/system-settings.repository.js';
import { TrainerProfilesRepository } from '../../src/modules/identity/trainer-profiles.repository.js';
import { UserTokensRepository } from '../../src/modules/identity/user-tokens.repository.js';
import { UsersRepository } from '../../src/modules/identity/users.repository.js';
import { SystemClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { PrismaService, UnitOfWork } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';
import { MAILER } from '../../src/platform/mail/index.js';
import { CurrentUser, type AuthenticatedUser } from '../../src/shared-kernel/auth/index.js';
import { PgRealtimeListener } from '../../src/platform/realtime/index.js';
import { WsAdapter } from '@nestjs/platform-ws';

/** Rota protegida só do teste: a guarda global vale para ela sem nenhum decorador. */
@Controller('test-guarded')
class GuardedController {
  @Get()
  whoami(@CurrentUser() user: AuthenticatedUser): AuthenticatedUser {
    return user;
  }
}

describe('JwtAuthGuard (HTTP)', () => {
  let app: NestFastifyApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const db = new InMemoryIdentity();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [GuardedController],
    })
      .overrideProvider(PgRealtimeListener)
      .useValue({})
      .overrideProvider(PrismaService)
      .useValue({ $queryRaw: vi.fn(), $connect: vi.fn(), $disconnect: vi.fn() })
      .overrideProvider(UnitOfWork)
      .useValue(db.uow)
      .overrideProvider(UsersRepository)
      .useValue(db.usersRepository)
      .overrideProvider(TrainerProfilesRepository)
      .useValue(db.trainerProfilesRepository)
      .overrideProvider(ConsentsRepository)
      .useValue(db.consentsRepository)
      .overrideProvider(SystemSettingsRepository)
      .useValue(db.settingsRepository)
      .overrideProvider(UserTokensRepository)
      .useValue(db.userTokensRepository)
      .overrideProvider(LoginSessionsRepository)
      .useValue(db.loginSessionsRepository)
      .overrideProvider(RefreshTokensRepository)
      .useValue(db.refreshTokensRepository)
      .overrideProvider(MAILER)
      .useValue(db.mailer)
      .compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(new UuidV7Generator(new SystemClock())),
    );
    app.useWebSocketAdapter(new WsAdapter(app));
    app.setGlobalPrefix('v1');
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'João',
        email: 'joao@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('o access token do login abre a rota protegida com o usuário dele', async () => {
    const login = await http()
      .post('/v1/auth/login')
      .send({ email: 'joao@exemplo.com', password: 'Senha1234' })
      .expect(200);

    const res = await http()
      .get('/v1/test-guarded')
      .set('Authorization', `Bearer ${login.body.data.accessToken as string}`)
      .expect(200);

    expect(res.body.data).toEqual({
      id: login.body.data.user.id,
      role: 'TRAINER',
      sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });

  it('sem token, com outro esquema ou com token inválido responde 401 UNAUTHENTICATED', async () => {
    for (const authorization of [undefined, 'Basic am9hbzpzZW5oYQ==', 'Bearer nao.e.jwt']) {
      const req = http().get('/v1/test-guarded');
      if (authorization) void req.set('Authorization', authorization);
      const res = await req.expect(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('as rotas públicas continuam abertas', async () => {
    await http().get('/v1/health').expect(200);
    await http().get('/v1/config').expect(200);
    await http().post('/v1/auth/forgot-password').send({ email: 'x@exemplo.com' }).expect(204);
  });
});
