import { SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import { hashEmailToken } from '../email-tokens.js';
import { LinkTokenInvalidError } from '../identity.errors.js';
import {
  InMemoryIdentity,
  SteppingClock,
  identityServices,
  MOBILE_CONTEXT,
  openSession,
} from './in-memory-identity.js';

const EMAIL = 'joao@exemplo.com';

async function setup() {
  const db = new InMemoryIdentity();
  const clock = new SteppingClock('2026-11-20T12:00:00Z');
  const ids = new SequentialIdGenerator(Array.from({ length: 50 }, (_, i) => `id-${i + 1}`));
  const services = identityServices(db, { clock, ids });
  await services.identity.registerTrainer({
    name: 'João',
    email: EMAIL,
    password: 'Senha1234',
    timezone: 'America/Sao_Paulo',
    cref: '123456-G/SP',
    specialties: [],
  });
  const user = () => {
    const [row] = db.users;
    if (!row) throw new Error('usuário não criado');
    return row;
  };
  const tokenFrom = (template: string) => {
    const message = [...db.sentMail].reverse().find((mail) => mail.template === template);
    const token = message ? new URL(message.actionUrl).searchParams.get('token') : null;
    if (!token) throw new Error(`nenhum e-mail ${template}`);
    return token;
  };
  return { db, clock, user, tokenFrom, ...services };
}

describe('verificação de e-mail', () => {
  it('o cadastro envia o link e guarda só o hash do token', async () => {
    const { db, tokenFrom } = await setup();

    const token = tokenFrom('email-verification');

    expect(db.tokens).toEqual([
      expect.objectContaining({
        purpose: 'EMAIL_VERIFICATION',
        tokenHash: hashEmailToken(token),
        expiresAt: new Date('2026-11-21T12:00:00Z'),
        usedAt: null,
      }),
    ]);
    expect(JSON.stringify(db.tokens)).not.toContain(token);
  });

  it('confirma o e-mail com o link e recusa o mesmo link na segunda vez', async () => {
    const { account, tokenFrom, user } = await setup();
    const token = tokenFrom('email-verification');

    await account.verifyEmail(token);
    expect(user().emailVerifiedAt).toEqual(new Date('2026-11-20T12:00:00Z'));

    await expect(account.verifyEmail(token)).rejects.toBeInstanceOf(LinkTokenInvalidError);
  });

  it('recusa link vencido (24 h) com 410 LINK_TOKEN_INVALID', async () => {
    const { account, tokenFrom, clock, user } = await setup();
    const token = tokenFrom('email-verification');
    clock.advanceMinutes(24 * 60);

    await expect(account.verifyEmail(token)).rejects.toMatchObject({
      code: 'LINK_TOKEN_INVALID',
      httpStatus: 410,
    });
    expect(user().emailVerifiedAt).toBeNull();
  });

  it('reenviar anula o link anterior; só o mais novo vale', async () => {
    const { account, tokenFrom } = await setup();
    const first = tokenFrom('email-verification');

    await account.resendEmailVerification('JOAO@exemplo.com');
    const second = tokenFrom('email-verification');

    expect(second).not.toBe(first);
    await expect(account.verifyEmail(first)).rejects.toBeInstanceOf(LinkTokenInvalidError);
    await expect(account.verifyEmail(second)).resolves.toBeUndefined();
  });

  it('reenvio para e-mail inexistente ou já verificado não envia nada e não falha', async () => {
    const { account, db, tokenFrom } = await setup();
    await account.verifyEmail(tokenFrom('email-verification'));
    const sent = db.sentMail.length;

    await account.resendEmailVerification(EMAIL);
    await account.resendEmailVerification('ninguem@exemplo.com');

    expect(db.sentMail).toHaveLength(sent);
  });

  it('token de redefinição não serve para verificar e-mail', async () => {
    const { account, tokenFrom } = await setup();
    await account.requestPasswordReset(EMAIL);

    await expect(account.verifyEmail(tokenFrom('password-reset'))).rejects.toBeInstanceOf(
      LinkTokenInvalidError,
    );
  });
});

describe('redefinição de senha', () => {
  it('forgot-password envia link de 1 hora; para e-mail inexistente não envia e não falha', async () => {
    const { account, db } = await setup();

    await account.requestPasswordReset('ninguem@exemplo.com');
    expect(db.sentMail.filter((mail) => mail.template === 'password-reset')).toHaveLength(0);

    await account.requestPasswordReset(EMAIL);
    const reset = db.tokens.find((token) => token.purpose === 'PASSWORD_RESET');
    expect(reset?.expiresAt).toEqual(new Date('2026-11-20T13:00:00Z'));
    expect(db.sentMail.at(-1)?.actionUrl).toMatch(/\/redefinir-senha\?token=/);
  });

  it('troca a senha, encerra todas as sessões e o login antigo deixa de valer', async () => {
    const { account, auth, db, tokenFrom, user } = await setup();
    db.sessions.push(
      openSession('s-1', user().id),
      openSession('s-2', user().id),
      openSession('s-outro', 'outro-usuario'),
    );
    await account.requestPasswordReset(EMAIL);

    await account.resetPassword(tokenFrom('password-reset'), 'NovaSenha42');

    expect(
      db.sessions.map(({ id, revokedAt, revokeReason }) => ({ id, revokedAt, revokeReason })),
    ).toEqual([
      { id: 's-1', revokedAt: expect.any(Date), revokeReason: 'PASSWORD_RESET' },
      { id: 's-2', revokedAt: expect.any(Date), revokeReason: 'PASSWORD_RESET' },
      { id: 's-outro', revokedAt: null, revokeReason: null },
    ]);
    await expect(auth.login(EMAIL, 'Senha1234', MOBILE_CONTEXT)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    await expect(auth.login(EMAIL, 'NovaSenha42', MOBILE_CONTEXT)).resolves.toMatchObject({
      user: { email: EMAIL, emailVerified: true },
    });
  });

  it('recusa o mesmo link na segunda vez', async () => {
    const { account, tokenFrom } = await setup();
    await account.requestPasswordReset(EMAIL);
    const token = tokenFrom('password-reset');

    await account.resetPassword(token, 'NovaSenha42');

    await expect(account.resetPassword(token, 'OutraSenha77')).rejects.toBeInstanceOf(
      LinkTokenInvalidError,
    );
  });

  it('recusa link vencido depois de 1 hora', async () => {
    const { account, tokenFrom, clock } = await setup();
    await account.requestPasswordReset(EMAIL);
    clock.advanceMinutes(60);

    await expect(
      account.resetPassword(tokenFrom('password-reset'), 'NovaSenha42'),
    ).rejects.toBeInstanceOf(LinkTokenInvalidError);
  });

  it('pedir outro link anula o anterior', async () => {
    const { account, tokenFrom } = await setup();
    await account.requestPasswordReset(EMAIL);
    const first = tokenFrom('password-reset');
    await account.requestPasswordReset(EMAIL);

    await expect(account.resetPassword(first, 'NovaSenha42')).rejects.toBeInstanceOf(
      LinkTokenInvalidError,
    );
    await expect(
      account.resetPassword(tokenFrom('password-reset'), 'NovaSenha42'),
    ).resolves.toBeUndefined();
  });

  it('senha fraca responde 422 sem queimar o link', async () => {
    const { account, tokenFrom } = await setup();
    await account.requestPasswordReset(EMAIL);
    const token = tokenFrom('password-reset');

    await expect(account.resetPassword(token, 'fraca')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(account.resetPassword(token, 'NovaSenha42')).resolves.toBeUndefined();
  });

  it('a redefinição tira o bloqueio de login', async () => {
    const { account, auth, tokenFrom, user } = await setup();
    for (let i = 0; i < 5; i++)
      await auth.login(EMAIL, 'SenhaErrada1', MOBILE_CONTEXT).catch(() => undefined);
    expect(user().lockedUntil).not.toBeNull();

    await account.requestPasswordReset(EMAIL);
    await account.resetPassword(tokenFrom('password-reset'), 'NovaSenha42');

    expect(user()).toMatchObject({ lockedUntil: null, failedLoginCount: 0 });
    await expect(auth.login(EMAIL, 'NovaSenha42', MOBILE_CONTEXT)).resolves.toBeDefined();
  });
});

describe('envio de e-mail', () => {
  it('falha no envio não desfaz o cadastro e aparece como emailVerificationSent=false', async () => {
    const db = new InMemoryIdentity();
    vi.mocked(db.mailer.send).mockRejectedValueOnce(new Error('smtp fora'));
    const { identity } = identityServices(db, {
      clock: new SteppingClock('2026-11-20T12:00:00Z'),
      ids: new SequentialIdGenerator(['u', 'c1', 'c2', 't1']),
    });

    const registered = await identity.registerTrainer({
      name: 'João',
      email: EMAIL,
      password: 'Senha1234',
      timezone: 'America/Sao_Paulo',
      cref: '123456-G/SP',
      specialties: [],
    });

    expect(registered.emailVerificationSent).toBe(false);
    expect(db.users).toHaveLength(1);
    expect(db.tokens).toHaveLength(1);
  });
});
