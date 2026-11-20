import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { SystemClock, UuidV7Generator } from '../../src/platform/clock-and-ids/index.js';
import { APP_CONFIG, loadConfig } from '../../src/platform/config/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createFastifyAdapter, ForcedError } from '../../src/platform/logging/index.js';
import { ERROR_REPORTER } from '../../src/shared-kernel/errors/index.js';

// O serviço de erros é trocado por um dublê: aqui importa o que o filtro global entrega a ele.

async function startApi(testRouteEnabled: boolean) {
  const report = vi.fn();
  const base = loadConfig(process.env);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue({ $queryRaw: vi.fn(), $connect: vi.fn(), $disconnect: vi.fn() })
    .overrideProvider(APP_CONFIG)
    .useValue({ ...base, errorTracking: { ...base.errorTracking, testRouteEnabled } })
    .overrideProvider(ERROR_REPORTER)
    .useValue({ report })
    .compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    createFastifyAdapter(new UuidV7Generator(new SystemClock())),
  );
  app.setGlobalPrefix('v1');
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return { app, report };
}

describe('rastreamento de erros (HTTP)', () => {
  let app: NestFastifyApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('erro forçado vai para o serviço de erros com o mesmo requestId do traceId', async () => {
    const started = await startApi(true);
    app = started.app;

    const res = await request(app.getHttpServer())
      .get('/v1/health/error')
      .set('X-Request-Id', 'cliente-req-0042')
      .expect(500);

    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Erro interno.', traceId: 'cliente-req-0042' },
    });
    expect(started.report).toHaveBeenCalledTimes(1);
    expect(started.report).toHaveBeenCalledWith(expect.any(ForcedError), {
      requestId: 'cliente-req-0042',
      method: 'GET',
      route: '/v1/health/error',
      userId: undefined,
    });
  });

  it('com a rota desligada responde 404 e nada é reportado', async () => {
    const started = await startApi(false);
    app = started.app;

    await request(app.getHttpServer()).get('/v1/health/error').expect(404);
    await request(app.getHttpServer()).get('/v1/nao-existe').expect(404);

    expect(started.report).not.toHaveBeenCalled();
  });
});
