import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { AUTH_RATE_LIMITS } from '../../src/platform/rate-limit/index.js';
import { SECURITY_HEADERS } from '../../src/platform/logging/index.js';
import { startIdentityApi } from './identity-app.js';

const login = { email: 'ninguem@exemplo.com', password: 'Senha1234' };

describe('limite de taxa (HTTP)', () => {
  let app: NestFastifyApplication;
  const http = () => request(app.getHttpServer());

  afterEach(async () => {
    await app?.close();
  });

  it('o login responde 429 RATE_LIMITED com Retry-After depois de 10 tentativas por minuto', async () => {
    ({ app } = await startIdentityApi());
    for (let i = 0; i < AUTH_RATE_LIMITS.login.limit; i++) {
      await http().post('/v1/auth/login').send(login).expect(401);
    }

    const blocked = await http().post('/v1/auth/login').send(login).expect(429);

    expect(blocked.body.error).toMatchObject({
      code: 'RATE_LIMITED',
      details: [{ retryAfterSeconds: expect.any(Number) }],
    });
    const retryAfter = Number(blocked.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(blocked.body.error.details[0].retryAfterSeconds).toBe(retryAfter);
  });

  it('o limite de uma rota não bloqueia as outras', async () => {
    ({ app } = await startIdentityApi());
    for (let i = 0; i <= AUTH_RATE_LIMITS.login.limit; i++) {
      await http().post('/v1/auth/login').send(login);
    }

    await http().post('/v1/auth/forgot-password').send({ email: login.email }).expect(204);
  });

  it('pedidos que disparam e-mail têm limite de 5 a cada 15 minutos', async () => {
    ({ app } = await startIdentityApi());
    for (let i = 0; i < AUTH_RATE_LIMITS.emailSending.limit; i++) {
      await http().post('/v1/auth/forgot-password').send({ email: login.email }).expect(204);
    }

    await http().post('/v1/auth/forgot-password').send({ email: login.email }).expect(429);
  });

  it('as rotas de saúde não têm limite (monitores)', async () => {
    ({ app } = await startIdentityApi());
    for (let i = 0; i < 110; i++) await http().get('/v1/health').expect(200);
  });

  it('sem proxy confiável, X-Forwarded-For forjado não escapa do limite', async () => {
    ({ app } = await startIdentityApi());
    for (let i = 0; i < AUTH_RATE_LIMITS.login.limit; i++) {
      await http().post('/v1/auth/login').set('X-Forwarded-For', `10.0.0.${i}`).send(login);
    }

    await http().post('/v1/auth/login').set('X-Forwarded-For', '10.0.0.99').send(login).expect(429);
  });

  it('atrás de 1 proxy confiável, cada cliente tem o próprio limite', async () => {
    ({ app } = await startIdentityApi({ trustProxyHops: 1 }));
    for (let i = 0; i < AUTH_RATE_LIMITS.login.limit; i++) {
      await http().post('/v1/auth/login').set('X-Forwarded-For', '203.0.113.7').send(login);
    }

    await http()
      .post('/v1/auth/login')
      .set('X-Forwarded-For', '203.0.113.7')
      .send(login)
      .expect(429);
    await http()
      .post('/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.20')
      .send(login)
      .expect(401);
  });
});

describe('CORS, cabeçalhos e tamanho do corpo (HTTP)', () => {
  let app: NestFastifyApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app } = await startIdentityApi());
  });

  afterAll(async () => {
    await app?.close();
  });

  it('origem não permitida é bloqueada: o navegador não recebe Access-Control-Allow-Origin', async () => {
    const preflight = await http()
      .options('/v1/auth/login')
      .set('Origin', 'https://site-malicioso.example')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');
    const simple = await http().get('/v1/health').set('Origin', 'https://site-malicioso.example');

    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
    expect(simple.headers['access-control-allow-origin']).toBeUndefined();

    const panel = await http().get('/v1/health').set('Origin', 'http://painel.teste');
    expect(panel.headers['access-control-allow-origin']).toBe('http://painel.teste');
  });

  it('toda resposta sai com os cabeçalhos de segurança, inclusive as de erro', async () => {
    const ok = await http().get('/v1/health').expect(200);
    const notFound = await http().get('/v1/nao-existe').expect(404);
    const unauthorized = await http().get('/v1/auth/sessions').expect(401);

    for (const res of [ok, notFound, unauthorized]) {
      for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
        expect(res.headers[name.toLowerCase()]).toBe(value);
      }
    }
  });

  it('corpo acima de 1 MiB responde 413 PAYLOAD_TOO_LARGE', async () => {
    const res = await http()
      .post('/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ email: 'a'.repeat(1_100_000), password: 'x' }))
      .expect(413);

    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
