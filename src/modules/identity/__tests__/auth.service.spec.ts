import { SequentialIdGenerator, type Clock } from '../../../platform/clock-and-ids/index.js';
import type { UnitOfWork } from '../../../platform/database/index.js';
import { AuthService } from '../auth.service.js';
import { AccountLockedError, InvalidCredentialsError } from '../identity.errors.js';
import { IdentityService } from '../identity.service.js';
import { OWASP_ARGON2ID, PasswordHasher } from '../password-hasher.js';
import type { TokenIssuer } from '../token-issuer.js';
import { InMemoryIdentity } from './in-memory-identity.js';

/** Relógio que o teste avança, para simular o fim do bloqueio. */
class SteppingClock implements Clock {
  private current: number;

  constructor(iso: string) {
    this.current = Date.parse(iso);
  }

  now(): Date {
    return new Date(this.current);
  }

  advanceMinutes(minutes: number): void {
    this.current += minutes * 60_000;
  }
}

const EMAIL = 'joao@exemplo.com';
const PASSWORD = 'Senha1234';

async function setup() {
  const db = new InMemoryIdentity();
  const clock = new SteppingClock('2026-11-20T12:00:00Z');
  const hasher = new PasswordHasher();
  const tokens: TokenIssuer = {
    issue: vi.fn(() =>
      Promise.resolve({ accessToken: 'access', expiresIn: 900, refreshToken: 'refresh' }),
    ),
  };
  const uow = db.uow as unknown as UnitOfWork;
  const identity = new IdentityService(
    uow,
    db.usersRepository,
    db.trainerProfilesRepository,
    db.consentsRepository,
    db.settingsRepository,
    hasher,
    clock,
    new SequentialIdGenerator(['user-1']),
  );
  await identity.createUser({
    name: 'João',
    email: EMAIL,
    password: PASSWORD,
    role: 'TRAINER',
    timezone: 'America/Sao_Paulo',
  });
  const auth = new AuthService(
    uow,
    db.usersRepository,
    db.settingsRepository,
    hasher,
    clock,
    tokens,
  );
  const user = () => {
    const [row] = db.users;
    if (!row) throw new Error('usuário não criado');
    return row;
  };
  return { auth, db, clock, tokens, hasher, user };
}

async function failTimes(auth: AuthService, times: number) {
  for (let i = 0; i < times; i++) {
    await auth.login(EMAIL, 'SenhaErrada1').catch(() => undefined);
  }
}

describe('AuthService.login', () => {
  it('entra com e-mail em qualquer caixa e devolve tokens e o usuário, sem o hash', async () => {
    const { auth, tokens } = await setup();

    const result = await auth.login('  JOAO@Exemplo.com ', PASSWORD);

    expect(result).toEqual({
      accessToken: 'access',
      expiresIn: 900,
      refreshToken: 'refresh',
      user: {
        id: 'user-1',
        name: 'João',
        email: EMAIL,
        role: 'TRAINER',
        timezone: 'America/Sao_Paulo',
        loadUnit: 'KG',
        emailVerified: false,
      },
    });
    expect(tokens.issue).toHaveBeenCalledWith({ id: 'user-1', role: 'TRAINER' });
  });

  it('senha errada e e-mail inexistente dão o mesmo 401 INVALID_CREDENTIALS', async () => {
    const { auth, hasher, tokens } = await setup();
    const verify = vi.spyOn(hasher, 'verify');

    const wrong = await auth.login(EMAIL, 'SenhaErrada1').catch((error: unknown) => error);
    const unknown = await auth.login('ninguem@exemplo.com', PASSWORD).catch((e: unknown) => e);

    expect(wrong).toBeInstanceOf(InvalidCredentialsError);
    expect(unknown).toBeInstanceOf(InvalidCredentialsError);
    expect((unknown as Error).message).toBe((wrong as Error).message);
    // O e-mail inexistente também passa por um Argon2id, para não responder mais rápido.
    expect(verify).toHaveBeenCalledTimes(2);
    expect(tokens.issue).not.toHaveBeenCalled();
  });

  it('bloqueia na 5ª falha seguida com 423 e retryAfterSeconds de 15 minutos', async () => {
    const { auth, user } = await setup();
    await failTimes(auth, 4);
    expect(user().failedLoginCount).toBe(4);

    const fifth = auth.login(EMAIL, 'SenhaErrada1');

    await expect(fifth).rejects.toBeInstanceOf(AccountLockedError);
    await expect(fifth).rejects.toMatchObject({
      code: 'ACCOUNT_LOCKED',
      httpStatus: 423,
      details: [{ retryAfterSeconds: 900 }],
    });
    expect(user().lockedUntil).toEqual(new Date('2026-11-20T12:15:00Z'));
  });

  it('durante o bloqueio recusa até a senha certa, sem conferir a senha', async () => {
    const { auth, clock, hasher } = await setup();
    await failTimes(auth, 5);
    clock.advanceMinutes(10);
    const verify = vi.spyOn(hasher, 'verify');

    await expect(auth.login(EMAIL, PASSWORD)).rejects.toMatchObject({
      code: 'ACCOUNT_LOCKED',
      details: [{ retryAfterSeconds: 300 }],
    });
    expect(verify).not.toHaveBeenCalled();
  });

  it('desbloqueia depois dos 15 minutos, entra e zera o bloqueio', async () => {
    const { auth, clock, user } = await setup();
    await failTimes(auth, 5);
    clock.advanceMinutes(15);

    await expect(auth.login(EMAIL, PASSWORD)).resolves.toMatchObject({ accessToken: 'access' });
    expect(user()).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
  });

  it('depois do bloqueio, volta a ter as 5 tentativas', async () => {
    const { auth, clock } = await setup();
    await failTimes(auth, 5);
    clock.advanceMinutes(15);
    await failTimes(auth, 4);

    await expect(auth.login(EMAIL, 'SenhaErrada1')).rejects.toBeInstanceOf(AccountLockedError);
  });

  it('o login certo zera as falhas anteriores', async () => {
    const { auth, user } = await setup();
    await failTimes(auth, 3);

    await auth.login(EMAIL, PASSWORD);
    expect(user().failedLoginCount).toBe(0);

    await failTimes(auth, 4);
    await expect(auth.login(EMAIL, 'SenhaErrada1')).rejects.toBeInstanceOf(AccountLockedError);
  });

  it('refaz o hash feito com parâmetros mais fracos que os atuais', async () => {
    const { auth, user, hasher } = await setup();
    const weak = new PasswordHasher({ ...OWASP_ARGON2ID, memory: 8_192, passes: 1 });
    user().passwordHash = await weak.hash(PASSWORD);

    await auth.login(EMAIL, PASSWORD);

    const stored = user().passwordHash ?? '';
    expect(stored).toMatch(/\$m=19456,t=2,p=1\$/);
    await expect(hasher.verify(PASSWORD, stored)).resolves.toBe(true);
  });

  it('conta excluída (LGPD) ou sem senha (só SSO) responde como e-mail inexistente', async () => {
    const { auth, user } = await setup();
    user().deletedAt = new Date('2026-11-01T00:00:00Z');
    await expect(auth.login(EMAIL, PASSWORD)).rejects.toBeInstanceOf(InvalidCredentialsError);

    user().deletedAt = null;
    user().passwordHash = null;
    await expect(auth.login(EMAIL, PASSWORD)).rejects.toBeInstanceOf(InvalidCredentialsError);
  });
});
