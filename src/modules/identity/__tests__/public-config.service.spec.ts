import type { UnitOfWork } from '../../../platform/database/index.js';
import { PublicConfigService } from '../public-config.service.js';
import { MissingSystemSettingError } from '../system-settings.repository.js';
import { InMemoryIdentity } from './in-memory-identity.js';

function setup() {
  const db = new InMemoryIdentity();
  const service = new PublicConfigService(db.uow as unknown as UnitOfWork, db.settingsRepository);
  return { db, service };
}

describe('PublicConfigService', () => {
  it('devolve só os parâmetros públicos, sem os limites de login', async () => {
    const { service } = setup();

    await expect(service.get()).resolves.toEqual({
      weeklyGoalDays: 5,
      validDayMinCompletedSetsPercent: 50,
      validDayMinDurationMinutes: 15,
      sessionEditWindowHours: 24,
      inviteExpiresInDays: 7,
      minAppVersion: '1.0.0',
      minAppVersionAndroid: '1.0.0',
      minAppVersionIos: '1.0.0',
      appUpdateUrlAndroid: null,
      appUpdateUrlIos: null,
      videoMaxDurationSeconds: 60,
      videoMaxBytes: 104857600,
    });
  });

  it('reflete o valor ajustado no banco, sem deploy', async () => {
    const { db, service } = setup();
    db.publicSettings.weeklyGoalDays = 4;
    db.publicSettings.minAppVersion = '1.3.0';

    await expect(service.get()).resolves.toMatchObject({
      weeklyGoalDays: 4,
      minAppVersion: '1.3.0',
    });
  });

  it('falha com a chave quando um parâmetro falta ou tem tipo errado', async () => {
    const { db, service } = setup();
    delete db.publicSettings.inviteExpiresInDays;
    await expect(service.get()).rejects.toThrow(/inviteExpiresInDays/);

    db.publicSettings.inviteExpiresInDays = 7;
    db.publicSettings.weeklyGoalDays = 'cinco';
    await expect(service.get()).rejects.toBeInstanceOf(MissingSystemSettingError);
  });
});
