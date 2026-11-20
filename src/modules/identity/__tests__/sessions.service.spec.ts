import { SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import { RefreshReusedError } from '../identity.errors.js';
import {
  InMemoryIdentity,
  MOBILE_CONTEXT,
  SteppingClock,
  WEB_CONTEXT,
  identityServices,
} from './in-memory-identity.js';

const EMAIL = 'joao@exemplo.com';
const PASSWORD = 'Senha1234';

async function setup() {
  const db = new InMemoryIdentity();
  const clock = new SteppingClock('2026-11-20T12:00:00Z');
  const ids = new SequentialIdGenerator(
    Array.from({ length: 200 }, (_, i) => `00000000-0000-7000-8000-${String(i).padStart(12, '0')}`),
  );
  const services = identityServices(db, { clock, ids });
  await services.identity.createUser({
    name: 'João',
    email: EMAIL,
    password: PASSWORD,
    role: 'TRAINER',
    timezone: 'America/Sao_Paulo',
  });
  return { db, clock, ...services };
}

describe('SessionsService', () => {
  it('o login abre uma sessão com o refresh guardado só como hash e o sid no access token', async () => {
    const { auth, db, accessTokens } = await setup();

    const login = await auth.login(EMAIL, PASSWORD, MOBILE_CONTEXT);

    expect(login.refreshToken).toMatch(/^rt_[A-Za-z0-9_-]{43}$/);
    const [session] = db.sessions;
    expect(session).toMatchObject({
      client: 'MOBILE',
      userAgent: 'okhttp/4.12',
      expiresAt: new Date('2026-12-20T12:00:00Z'),
      revokedAt: null,
    });
    expect(db.refreshRows).toHaveLength(1);
    expect(JSON.stringify(db.refreshRows)).not.toContain(login.refreshToken);
    await expect(accessTokens.verify(login.accessToken)).resolves.toMatchObject({
      sessionId: session?.id,
    });
  });

  it('na web a sessão vale 12 horas sem uso; cada refresh renova o prazo', async () => {
    const { auth, sessions, clock, db } = await setup();
    const login = await auth.login(EMAIL, PASSWORD, WEB_CONTEXT);
    expect(db.sessions[0]?.expiresAt).toEqual(new Date('2026-11-21T00:00:00Z'));

    clock.advanceMinutes(11 * 60);
    const renewed = await sessions.refresh(login.refreshToken);
    expect(db.sessions[0]?.expiresAt).toEqual(new Date('2026-11-21T11:00:00Z'));

    clock.advanceMinutes(12 * 60);
    await expect(sessions.refresh(renewed.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it('renovar troca o refresh: o novo vale e o par sai na mesma sessão', async () => {
    const { auth, sessions, accessTokens, db } = await setup();
    const login = await auth.login(EMAIL, PASSWORD, MOBILE_CONTEXT);

    const renewed = await sessions.refresh(login.refreshToken);

    expect(renewed.refreshToken).not.toBe(login.refreshToken);
    expect(db.sessions).toHaveLength(1);
    await expect(accessTokens.verify(renewed.accessToken)).resolves.toMatchObject({
      sessionId: db.sessions[0]?.id,
    });
    await expect(sessions.refresh(renewed.refreshToken)).resolves.toBeDefined();
  });

  it('reusar um refresh já trocado derruba a família inteira (REFRESH_REUSED)', async () => {
    const { auth, sessions, db } = await setup();
    const login = await auth.login(EMAIL, PASSWORD, MOBILE_CONTEXT);
    const legit = await sessions.refresh(login.refreshToken);

    const reuse = sessions.refresh(login.refreshToken);

    await expect(reuse).rejects.toBeInstanceOf(RefreshReusedError);
    await expect(reuse).rejects.toMatchObject({ code: 'REFRESH_REUSED', httpStatus: 401 });
    expect(db.sessions[0]).toMatchObject({ revokedAt: expect.any(Date), revokeReason: 'REUSE' });
    // Quem tinha o refresh legítimo também perde a sessão: não dá para saber quem é o atacante.
    await expect(sessions.refresh(legit.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it('o reuso só derruba a sessão comprometida, não as outras do usuário', async () => {
    const { auth, sessions, db } = await setup();
    const phone = await auth.login(EMAIL, PASSWORD, MOBILE_CONTEXT);
    const browser = await auth.login(EMAIL, PASSWORD, WEB_CONTEXT);
    await sessions.refresh(phone.refreshToken);

    await expect(sessions.refresh(phone.refreshToken)).rejects.toBeInstanceOf(RefreshReusedError);

    expect(db.sessions.map((s) => s.revokeReason)).toEqual(['REUSE', null]);
    await expect(sessions.refresh(browser.refreshToken)).resolves.toBeDefined();
  });

  it('refresh desconhecido responde UNAUTHENTICATED', async () => {
    const { sessions } = await setup();
    await expect(sessions.refresh('rt_inexistente')).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it('logout encerra só a sessão atual; logout-all encerra todas', async () => {
    const { auth, sessions, accessTokens, db } = await setup();
    const phone = await auth.login(EMAIL, PASSWORD, MOBILE_CONTEXT);
    const browser = await auth.login(EMAIL, PASSWORD, WEB_CONTEXT);
    const tablet = await auth.login(EMAIL, PASSWORD, MOBILE_CONTEXT);

    await sessions.logout(await accessTokens.verify(phone.accessToken));

    expect(db.sessions.map((s) => s.revokeReason)).toEqual(['LOGOUT', null, null]);
    await expect(sessions.refresh(phone.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });

    await sessions.logoutAll(await accessTokens.verify(browser.accessToken));

    expect(db.sessions.map((s) => s.revokeReason)).toEqual(['LOGOUT', 'LOGOUT_ALL', 'LOGOUT_ALL']);
    await expect(sessions.refresh(tablet.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });

  it('redefinir a senha derruba o refresh das sessões abertas', async () => {
    const { auth, sessions, account, db } = await setup();
    const login = await auth.login(EMAIL, PASSWORD, MOBILE_CONTEXT);
    await account.requestPasswordReset(EMAIL);
    const message = db.sentMail.at(-1);
    const token = message ? (new URL(message.actionUrl).searchParams.get('token') ?? '') : '';

    await account.resetPassword(token, 'NovaSenha42');

    await expect(sessions.refresh(login.refreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });
});
