import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { startIdentityApi } from './identity-app.js';

// Contrato da web: refresh em cookie HttpOnly, nunca no corpo, e refresh por cookie protegido
// por cabeçalho anti-CSRF e origem. O painel dos testes é http://painel.teste (setup-env).

const PANEL = 'http://painel.teste';
const account = {
  name: 'João Silva',
  email: 'joao@exemplo.com',
  password: 'Senha1234',
  timezone: 'America/Sao_Paulo',
  cref: '123456-G/SP',
  acceptedTerms: true,
};

function cookieValue(setCookie: string | string[] | undefined): string {
  const header = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  const match = header ? /^ft_refresh=([^;]*)/.exec(header) : null;
  if (!match) throw new Error(`sem cookie ft_refresh: ${String(header)}`);
  return match[1] ?? '';
}

describe('sessão da web (HTTP)', () => {
  let app: NestFastifyApplication;
  const http = () => request(app.getHttpServer());

  const webLogin = () =>
    http()
      .post('/v1/auth/login')
      .set('X-Client', 'web')
      .set('Origin', PANEL)
      .send({ email: account.email, password: account.password })
      .expect(200);

  const webRefresh = (cookie: string) =>
    http()
      .post('/v1/auth/refresh')
      .set('X-Client', 'web')
      .set('Origin', PANEL)
      .set('X-CSRF-Protection', '1')
      .set('Cookie', `outro=1; ft_refresh=${cookie}`);

  beforeEach(async () => {
    ({ app } = await startIdentityApi());
    await http().post('/v1/auth/register/trainer').send(account).expect(201);
  });

  afterEach(async () => {
    await app?.close();
  });

  it('login web entrega o refresh só no cookie HttpOnly, Secure, SameSite=None, de 12 h', async () => {
    const res = await webLogin();

    expect(res.body.data).not.toHaveProperty('refreshToken');
    expect(res.body.data).toMatchObject({ accessToken: expect.any(String), expiresIn: 900 });
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/^ft_refresh=rt_[A-Za-z0-9_-]{43}; /);
    expect(setCookie).toContain('Path=/v1/auth');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=None');
    expect(setCookie).toContain('Max-Age=43200');
  });

  it('refresh web com cookie e cabeçalho anti-CSRF troca o cookie e não põe o refresh no corpo', async () => {
    const first = cookieValue((await webLogin()).headers['set-cookie']);

    const res = await webRefresh(first).send().expect(200);

    expect(res.body.data).toEqual({ accessToken: expect.any(String), expiresIn: 900 });
    const second = cookieValue(res.headers['set-cookie']);
    expect(second).not.toBe(first);
    await webRefresh(second).send().expect(200);
  });

  it('sem o cabeçalho anti-CSRF ou vindo de outra origem responde 403 FORBIDDEN', async () => {
    const cookie = cookieValue((await webLogin()).headers['set-cookie']);

    const noHeader = await http()
      .post('/v1/auth/refresh')
      .set('Origin', PANEL)
      .set('Cookie', `ft_refresh=${cookie}`)
      .expect(403);
    const otherOrigin = await http()
      .post('/v1/auth/refresh')
      .set('Origin', 'https://site-malicioso.example')
      .set('X-CSRF-Protection', '1')
      .set('Cookie', `ft_refresh=${cookie}`)
      .expect(403);

    expect(noHeader.body.error.code).toBe('FORBIDDEN');
    expect(otherOrigin.body.error.code).toBe('FORBIDDEN');
    // As tentativas recusadas não consumiram o refresh.
    await webRefresh(cookie).send().expect(200);
  });

  it('reuso pela web responde REFRESH_REUSED e apaga o cookie', async () => {
    const first = cookieValue((await webLogin()).headers['set-cookie']);
    await webRefresh(first).send().expect(200);

    const reuse = await webRefresh(first).send().expect(401);

    expect(reuse.body.error.code).toBe('REFRESH_REUSED');
    expect(String(reuse.headers['set-cookie'])).toMatch(/^ft_refresh=; .*Max-Age=0/);
  });

  it('sem cookie responde 401 UNAUTHENTICATED', async () => {
    const res = await http()
      .post('/v1/auth/refresh')
      .set('Origin', PANEL)
      .set('X-CSRF-Protection', '1')
      .send()
      .expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('logout apaga o cookie', async () => {
    const login = await webLogin();

    const res = await http()
      .post('/v1/auth/logout')
      .set('Authorization', `Bearer ${login.body.data.accessToken as string}`)
      .expect(204);

    expect(String(res.headers['set-cookie'])).toMatch(/^ft_refresh=; .*Max-Age=0/);
  });

  it('mobile continua com o refresh no corpo e sem cookie', async () => {
    const res = await http()
      .post('/v1/auth/login')
      .set('X-Client', 'mobile')
      .send({ email: account.email, password: account.password })
      .expect(200);

    expect(res.body.data.refreshToken).toMatch(/^rt_/);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('CORS: o painel pode chamar com credenciais e ler o X-Request-Id; outra origem não', async () => {
    const allowed = await http()
      .options('/v1/auth/refresh')
      .set('Origin', PANEL)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'x-csrf-protection,x-request-id,x-client');
    expect(allowed.status).toBe(204);
    expect(allowed.headers['access-control-allow-origin']).toBe(PANEL);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    expect(String(allowed.headers['access-control-allow-headers'])).toMatch(/X-CSRF-Protection/);
    expect(String(allowed.headers['access-control-allow-headers'])).toMatch(/X-Request-Id/);

    const simple = await http().get('/v1/health').set('Origin', PANEL).expect(200);
    expect(String(simple.headers['access-control-expose-headers'])).toMatch(/X-Request-Id/);

    const blocked = await http()
      .options('/v1/auth/refresh')
      .set('Origin', 'https://site-malicioso.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('sessões ativas (HTTP)', () => {
  let app: NestFastifyApplication;
  const http = () => request(app.getHttpServer());
  const loginAs = async (email: string, client: string, userAgent: string) =>
    (
      await http()
        .post('/v1/auth/login')
        .set('X-Client', client)
        .set('User-Agent', userAgent)
        .send({ email, password: account.password })
        .expect(200)
    ).body.data.accessToken as string;

  beforeEach(async () => {
    ({ app } = await startIdentityApi());
    await http().post('/v1/auth/register/trainer').send(account).expect(201);
    await http()
      .post('/v1/auth/register/trainer')
      .send({ ...account, email: 'outra@exemplo.com' })
      .expect(201);
  });

  afterEach(async () => {
    await app?.close();
  });

  it('lista as sessões abertas marcando a atual e encerra outra pelo id', async () => {
    const phone = await loginAs(account.email, 'mobile', 'okhttp/4.12');
    const browser = await loginAs(account.email, 'web', 'Mozilla/5.0');

    const list = await http()
      .get('/v1/auth/sessions')
      .set('Authorization', `Bearer ${browser}`)
      .expect(200);

    expect(list.body.data).toEqual([
      expect.objectContaining({ client: 'WEB', userAgent: 'Mozilla/5.0', current: true }),
      expect.objectContaining({ client: 'MOBILE', userAgent: 'okhttp/4.12', current: false }),
    ]);
    const phoneSession = (list.body.data as { id: string; current: boolean }[]).find(
      (session) => !session.current,
    );

    await http()
      .delete(`/v1/auth/sessions/${phoneSession?.id ?? ''}`)
      .set('Authorization', `Bearer ${browser}`)
      .expect(204);

    const after = await http()
      .get('/v1/auth/sessions')
      .set('Authorization', `Bearer ${phone}`)
      .expect(200);
    expect(after.body.data).toHaveLength(1);
  });

  it('sessão de outro usuário responde 404, sem revelar que existe', async () => {
    const mine = await loginAs(account.email, 'mobile', 'okhttp/4.12');
    const theirs = await loginAs('outra@exemplo.com', 'mobile', 'okhttp/4.12');
    const theirSessions = await http()
      .get('/v1/auth/sessions')
      .set('Authorization', `Bearer ${theirs}`)
      .expect(200);
    const [theirSession] = theirSessions.body.data as { id: string }[];

    const res = await http()
      .delete(`/v1/auth/sessions/${theirSession?.id ?? ''}`)
      .set('Authorization', `Bearer ${mine}`)
      .expect(404);

    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('exige login e id em formato de UUID', async () => {
    await http().get('/v1/auth/sessions').expect(401);
    const token = await loginAs(account.email, 'mobile', 'okhttp/4.12');
    await http()
      .delete('/v1/auth/sessions/nao-e-uuid')
      .set('Authorization', `Bearer ${token}`)
      .expect(422);
  });
});
