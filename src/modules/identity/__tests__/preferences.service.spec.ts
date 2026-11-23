import { FixedClock } from '../../../platform/clock-and-ids/index.js';
import type { TransactionContext, UnitOfWork } from '../../../platform/database/index.js';
import type { AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { PreferencesService } from '../preferences.service.js';
import { updatePreferencesSchema } from '../schemas/preferences.schema.js';
import type { SystemSettingsRepository } from '../system-settings.repository.js';
import { InMemoryPreferences } from './in-memory-preferences.js';

const ANA: AuthenticatedUser = {
  id: '00000000-0000-7000-8000-000000000003',
  role: 'STUDENT',
  sessionId: 's',
};

function setup() {
  const db = new InMemoryPreferences();
  const uow = {
    run: <T>(work: (tx: TransactionContext) => Promise<T>) => work({} as TransactionContext),
  } as unknown as UnitOfWork;
  const settings = {
    getValues: () => Promise.resolve({ quietHoursStartHour: 22, quietHoursEndHour: 8 }),
  } as unknown as SystemSettingsRepository;
  const service = new PreferencesService(
    uow,
    db.repository,
    settings,
    new FixedClock(new Date('2026-11-22T12:00:00Z')),
  );
  return { db, service };
}

describe('preferências de notificação', () => {
  it('quem nunca mudou nada recebe os padrões (silencioso de system_settings, lembrete desligado)', async () => {
    const { service, db } = setup();
    expect(await service.get(ANA)).toEqual({
      categories: {
        newWorkout: true,
        messages: true,
        workoutReminder: true,
        streakAtRisk: true,
        achievements: true,
      },
      workoutReminder: { time: null, weekdays: [] },
      quietHours: { start: '22:00', end: '08:00' },
      messagePreview: true,
    });
    expect(db.rows.size).toBe(0);
  });

  it('PATCH muda só o que veio e mantém o resto', async () => {
    const { service } = setup();
    await service.update(ANA, { categories: { messages: false } });
    const updated = await service.update(ANA, {
      workoutReminder: { time: '18:30', weekdays: ['FRI', 'MON'] },
      messagePreview: false,
    });

    expect(updated).toMatchObject({
      categories: { messages: false, newWorkout: true },
      workoutReminder: { time: '18:30', weekdays: ['MON', 'FRI'] },
      quietHours: { start: '22:00', end: '08:00' },
      messagePreview: false,
    });
    expect(await service.get(ANA)).toEqual(updated);
  });

  it('quietHours null desliga o horário silencioso', async () => {
    const { service } = setup();
    expect((await service.update(ANA, { quietHours: null })).quietHours).toBeNull();
  });

  it.each([
    { corpo: { workoutReminder: { time: '24:00' } }, campo: 'workoutReminder.time' },
    { corpo: { workoutReminder: { weekdays: ['MON', 'MON'] } }, campo: 'workoutReminder.weekdays' },
    { corpo: { quietHours: { start: '22:00', end: '22:00' } }, campo: 'quietHours.end' },
    { corpo: { outra: true }, campo: '' },
  ])('recusa $campo inválido', ({ corpo, campo }) => {
    const result = updatePreferencesSchema.safeParse(corpo);
    expect(result.success).toBe(false);
    if (campo) expect(result.error?.issues[0]?.path.join('.')).toBe(campo);
  });
});
