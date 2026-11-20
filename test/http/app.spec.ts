import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import {
  CLOCK,
  FixedClock,
  SystemClock,
  UuidV7Generator,
} from '../../src/platform/clock-and-ids/index.js';
import { PrismaService } from '../../src/platform/database/index.js';
import { createFastifyAdapter } from '../../src/platform/logging/index.js';

// Sobe o processo api de verdade (módulos, filtro global, logging), sem banco:
// o PrismaService é trocado por um dublê. Testes com Postgres real ficam em test/integration.
// As variáveis de ambiente vêm de test/setup-env.ts.

describe('processo api (HTTP)', () => {
  let app: NestFastifyApplication;
  const http = () => request(app.getHttpServer());
  const queryRaw = vi.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({ $queryRaw: queryRaw, $connect: vi.fn(), $disconnect: vi.fn() })
      .overrideProvider(CLOCK)
      .useValue(new FixedClock('2026-11-12T14:03:22Z'))
      .compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(new UuidV7Generator(new SystemClock())),
    );
    app.setGlobalPrefix('v1');
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('GET /v1/health responde 200 no envelope { data } com X-Request-Id, sem consultar o banco', async () => {
    queryRaw.mockClear();
    const res = await http().get('/v1/health').expect(200);
    expect(res.body).toEqual({ data: { status: 'ok', checkedAt: '2026-11-12T14:03:22.000Z' } });
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('GET /v1/health/ready responde 200 com o banco no ar', async () => {
    queryRaw.mockResolvedValueOnce([1]);
    const res = await http().get('/v1/health/ready').expect(200);
    expect(res.body).toEqual({
      data: { status: 'ok', checks: { database: 'ok' }, checkedAt: '2026-11-12T14:03:22.000Z' },
    });
  });

  it('GET /v1/health/ready responde 503 quando o banco cai, e /v1/health continua 200', async () => {
    queryRaw.mockRejectedValueOnce(new Error('offline'));
    const res = await http().get('/v1/health/ready').expect(503);
    expect(res.body.data).toMatchObject({ status: 'down', checks: { database: 'down' } });
    await http().get('/v1/health').expect(200);
  });

  it('rota inexistente usa o formato de erro da API com o mesmo traceId do cabeçalho', async () => {
    const res = await http()
      .get('/v1/nao-existe')
      .set('X-Request-Id', 'cliente-req-0001')
      .expect(404);
    expect(res.headers['x-request-id']).toBe('cliente-req-0001');
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: expect.any(String), traceId: 'cliente-req-0001' },
    });
  });
});
