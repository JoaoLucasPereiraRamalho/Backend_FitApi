import { FixedClock, SequentialIdGenerator } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../../shared-kernel/errors/index.js';
import { DevicesService } from '../devices.service.js';
import { registerDeviceSchema } from '../schemas/devices.schema.js';
import { InMemoryDevices } from './in-memory-devices.js';

const ANA: AuthenticatedUser = {
  id: '00000000-0000-7000-8000-000000000003',
  role: 'STUDENT',
  sessionId: 's1',
};
const BIA: AuthenticatedUser = {
  id: '00000000-0000-7000-8000-000000000004',
  role: 'STUDENT',
  sessionId: 's2',
};
const TOKEN = 'ExponentPushToken[abc123]';

function setup() {
  const db = new InMemoryDevices();
  const clock = new FixedClock(new Date('2026-11-22T12:00:00Z'));
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const ids = new SequentialIdGenerator(
    Array.from(
      { length: 10 },
      (_, i) => `00000000-0000-7000-d000-${String(i + 1).padStart(12, '0')}`,
    ),
  );
  return { db, clock, service: new DevicesService(uow, db.repository, clock, ids) };
}

describe('aparelhos de push', () => {
  it('registra o token e registrar de novo só atualiza versão e último uso', async () => {
    const { db, clock, service } = setup();
    const first = await service.register(ANA, {
      pushToken: TOKEN,
      platform: 'ANDROID',
      appVersion: '1.0.0',
    });
    clock.set(new Date('2026-11-23T08:00:00Z'));
    const again = await service.register(ANA, {
      pushToken: TOKEN,
      platform: 'ANDROID',
      appVersion: '1.1.0',
    });

    expect(again).toEqual({
      id: first.id,
      platform: 'ANDROID',
      appVersion: '1.1.0',
      createdAt: '2026-11-22T12:00:00.000Z',
      lastSeenAt: '2026-11-23T08:00:00.000Z',
    });
    expect(db.rows).toHaveLength(1);
  });

  it('outra conta no mesmo aparelho assume o token (a anterior deixa de receber)', async () => {
    const { db, service } = setup();
    await service.register(ANA, { pushToken: TOKEN, platform: 'IOS', appVersion: '1.0.0' });
    await service.register(BIA, { pushToken: TOKEN, platform: 'IOS', appVersion: '1.0.0' });

    expect(db.rows.map((row) => row.userId)).toEqual([BIA.id]);
  });

  it('remove o próprio aparelho; o de outra conta é 404', async () => {
    const { db, service } = setup();
    const device = await service.register(ANA, {
      pushToken: TOKEN,
      platform: 'IOS',
      appVersion: '1.0.0',
    });

    await expect(service.remove(BIA, device.id)).rejects.toBeInstanceOf(NotFoundError);
    await service.remove(ANA, device.id);
    expect(db.rows).toEqual([]);
    await expect(service.remove(ANA, device.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it.each([
    { token: 'ExponentPushToken[xyz]', ok: true },
    { token: 'ExpoPushToken[xyz]', ok: true },
    { token: 'fcm-token-cru', ok: false },
    { token: 'ExponentPushToken[]', ok: false },
  ])('valida o formato do token: $token', ({ token, ok }) => {
    expect(
      registerDeviceSchema.safeParse({ pushToken: token, platform: 'ANDROID', appVersion: '1.0.0' })
        .success,
    ).toBe(ok);
  });
});
