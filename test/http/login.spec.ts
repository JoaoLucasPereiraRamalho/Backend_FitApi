import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import { ConsentsRepository } from '../../src/modules/identity/consents.repository.js';
import { SystemSettingsRepository } from '../../src/modules/identity/system-settings.repository.js';
import { TrainerProfilesRepository } from '../../src/modules/identity/trainer-profiles.repository.js';
import { UsersRepository } from '../../src/modules/identity/users.repository.js';
import { SystemClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { PrismaService, UnitOfWork } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';

// Processo api com os repositórios de identity em memória. O desbloqueio por tempo está nos
// testes do AuthService (relógio controlado); aqui fica o contrato HTTP.

const account = {
  name: 'João Silva',
  email: 'joao@exemplo.com',
  password: 'Senha1234',
  timezone: 'America/Sao_Paulo',
  cref: '123456-G/SP',
  acceptedTerms: true,
};

describe('POST /v1/auth/login (HTTP)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;
  const http = () => request(app.getHttpServer());
  const login = (email: string, password: string) =>
    http().post('/v1/auth/login').send({ email, password });

  beforeEach(async () => {
    db = new InMemoryIdentity();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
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
      .compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(new UuidV7Generator(new SystemClock())),
    );
    app.setGlobalPrefix('v1');
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    await http().post('/v1/auth/register/trainer').send(account).expect(201);
  });

  afterEach(async () => {
    await app?.close();
  });

  it('responde 200 com tokens e o usuário no formato do contrato', async () => {
    const res = await login('JOAO@exemplo.com', 'Senha1234').expect(200);

    expect(res.body).toEqual({
      data: {
        accessToken: expect.any(String),
        expiresIn: 900,
        refreshToken: expect.any(String),
        user: {
          id: expect.stringMatching(/^[0-9a-f-]{36}$/),
          name: 'João Silva',
          email: 'joao@exemplo.com',
          role: 'TRAINER',
          timezone: 'America/Sao_Paulo',
          loadUnit: 'KG',
          emailVerified: false,
        },
      },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/argon2|passwordHash|Senha1234/);
  });

  it('senha errada e e-mail inexistente recebem a mesma resposta 401', async () => {
    const wrong = await login('joao@exemplo.com', 'SenhaErrada1').expect(401);
    const unknown = await login('ninguem@exemplo.com', 'Senha1234').expect(401);

    type ErrorBody = { error: Record<string, unknown> };
    const withoutTrace = ({ error }: ErrorBody) => ({ ...error, traceId: undefined });
    expect(withoutTrace(wrong.body as ErrorBody)).toEqual(withoutTrace(unknown.body as ErrorBody));
    expect(wrong.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('a 5ª falha seguida bloqueia: 423 ACCOUNT_LOCKED com retryAfterSeconds, até com a senha certa', async () => {
    for (let i = 0; i < 4; i++) await login('joao@exemplo.com', 'SenhaErrada1').expect(401);

    const fifth = await login('joao@exemplo.com', 'SenhaErrada1').expect(423);
    expect(fifth.body.error).toMatchObject({
      code: 'ACCOUNT_LOCKED',
      details: [{ retryAfterSeconds: 900 }],
    });

    const correct = await login('joao@exemplo.com', 'Senha1234').expect(423);
    expect(correct.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('corpo sem e-mail ou senha responde 422', async () => {
    const res = await http().post('/v1/auth/login').send({ email: '' }).expect(422);
    const fields = (res.body.error.details as { field: string }[]).map(({ field }) => field);
    expect(fields).toEqual(expect.arrayContaining(['email', 'password']));
  });
});
