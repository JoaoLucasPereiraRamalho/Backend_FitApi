import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryIdentity } from '../../src/modules/identity/__tests__/in-memory-identity.js';
import type { InMemoryDevices } from '../../src/modules/identity/__tests__/in-memory-devices.js';
import { AccountDeletionJob } from '../../src/modules/identity/account-deletion.job.js';
import { IdentityPersonalData } from '../../src/modules/identity/identity-personal-data.js';
import { FixedClock } from '../../src/platform/clock-and-ids/index.js';
import { startIdentityApi } from './identity-app.js';

describe('exclusão da conta pelo titular (HTTP + job)', () => {
  let app: NestFastifyApplication;
  let db: InMemoryIdentity;
  let devices: InMemoryDevices;
  let token: string;
  const clock = new FixedClock('2026-11-23T12:00:00Z');
  const http = () => request(app.getHttpServer());
  const bearer = () => ({ Authorization: `Bearer ${token}` });
  const login = async () => {
    token = (
      await http()
        .post('/v1/auth/login')
        .send({ email: 'ana@exemplo.com', password: 'Senha1234' })
        .expect(200)
    ).body.data.accessToken as string;
  };

  beforeEach(async () => {
    clock.set(new Date('2026-11-23T12:00:00Z'));
    ({ app, db, devices } = await startIdentityApi({ clock }));
    await http()
      .post('/v1/auth/register/student')
      .send({
        name: 'Ana',
        email: 'ana@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        acceptedTerms: true,
      })
      .expect(201);
    await login();
    await http()
      .post('/v1/me/devices')
      .set(bearer())
      .send({ pushToken: 'ExponentPushToken[ana]', platform: 'ANDROID', appVersion: '1.0.0' })
      .expect(201);
  });

  afterEach(async () => {
    await app?.close();
  });

  /** O job como o worker roda, com uma seção falsa no lugar das dos outros módulos. */
  function job() {
    const worker = app.get(AccountDeletionJob);
    const section = { section: 'treinos', collect: vi.fn(), erase: vi.fn(() => Promise.resolve()) };
    Object.assign(worker, { sources: [section] });
    const account = vi.spyOn(app.get(IdentityPersonalData), 'erase').mockResolvedValue();
    return { worker, section, account };
  }

  it('senha errada é 422; certa agenda, encerra sessões e aparelhos e avisa', async () => {
    const wrong = await http()
      .delete('/v1/me')
      .set(bearer())
      .send({ password: 'Errada123' })
      .expect(422);
    expect(wrong.body.error.details[0].field).toBe('password');

    const res = await http()
      .delete('/v1/me')
      .set(bearer())
      .send({ password: 'Senha1234' })
      .expect(202);
    expect(res.body.data).toEqual({
      requestedAt: '2026-11-23T12:00:00.000Z',
      scheduledFor: '2026-11-30T12:00:00.000Z',
    });
    expect(db.sessions.every((session) => session.revokeReason === 'ACCOUNT_DELETED')).toBe(true);
    expect(devices.rows).toHaveLength(0);
    expect(db.sentMail.at(-1)).toMatchObject({ template: 'account-deletion-scheduled' });
  });

  it('com o provedor de e-mail fora do ar o pedido continua agendado e responde 202', async () => {
    vi.spyOn(db.mailer, 'send').mockRejectedValue(new Error('HTTP 503'));

    await http().delete('/v1/me').set(bearer()).send({ password: 'Senha1234' }).expect(202);

    expect(db.sessions.every((session) => session.revokeReason === 'ACCOUNT_DELETED')).toBe(true);
  });

  it('entrar de novo no prazo e cancelar mantém a conta', async () => {
    await http().delete('/v1/me').set(bearer()).send({ password: 'Senha1234' }).expect(202);
    await login();
    const scheduled = await http().get('/v1/me/deletion').set(bearer()).expect(200);
    expect(scheduled.body.data.scheduledFor).toBe('2026-11-30T12:00:00.000Z');

    await http().delete('/v1/me/deletion').set(bearer()).expect(204);
    const none = await http().get('/v1/me/deletion').set(bearer()).expect(200);
    expect(none.body.data).toBeNull();

    clock.set(new Date('2026-12-01T00:00:00Z'));
    const { worker, account } = job();
    expect(await worker.run()).toBe(0);
    expect(account).not.toHaveBeenCalled();
  });

  it('antes do prazo o job não apaga; depois apaga cada seção e por fim a conta', async () => {
    await http().delete('/v1/me').set(bearer()).send({ password: 'Senha1234' }).expect(202);
    const { worker, section, account } = job();

    clock.set(new Date('2026-11-30T11:59:00Z'));
    expect(await worker.run()).toBe(0);

    clock.set(new Date('2026-11-30T12:00:00Z'));
    expect(await worker.run()).toBe(1);
    const user = { id: db.users[0]!.id, name: 'Ana', email: 'ana@exemplo.com', role: 'STUDENT' };
    expect(section.erase).toHaveBeenCalledWith(user, new Date('2026-11-30T12:00:00Z'));
    expect(account).toHaveBeenCalledWith(user, new Date('2026-11-30T12:00:00Z'));
    expect(section.erase.mock.invocationCallOrder[0]).toBeLessThan(
      account.mock.invocationCallOrder[0]!,
    );
    expect(db.sentMail.at(-1)).toMatchObject({
      template: 'account-deleted',
      to: 'ana@exemplo.com',
    });
  });

  it('uma seção que falha deixa a conta na fila para a próxima rodada', async () => {
    await http().delete('/v1/me').set(bearer()).send({ password: 'Senha1234' }).expect(202);
    const { worker, section, account } = job();
    section.erase.mockRejectedValueOnce(new Error('armazenamento fora'));
    clock.set(new Date('2026-12-01T00:00:00Z'));

    expect(await worker.run()).toBe(0);
    expect(account).not.toHaveBeenCalled();
    expect(await worker.run()).toBe(1);
  });
});
