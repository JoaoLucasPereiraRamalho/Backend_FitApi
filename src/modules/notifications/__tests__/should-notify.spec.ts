import type { NotificationPreferences } from '../../identity/index.js';
import { inQuietHours, shouldNotify } from '../should-notify.js';

const prefs = (overrides: Partial<NotificationPreferences> = {}): NotificationPreferences => ({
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
  ...overrides,
});
const at = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h! * 60 + m!;
};

describe('shouldNotify: preferências e horário silencioso', () => {
  it.each([
    { caso: 'tudo ligado, de tarde', tipo: 'TRAINER_MESSAGE', hora: '15:00', push: true },
    {
      caso: 'mensagens desligadas',
      tipo: 'TRAINER_MESSAGE',
      hora: '15:00',
      push: false,
      off: 'messages',
    },
    {
      caso: 'novo treino desligado',
      tipo: 'NEW_MESOCYCLE',
      hora: '15:00',
      push: false,
      off: 'newWorkout',
    },
    {
      caso: 'conquistas desligadas: badge',
      tipo: 'BADGE_UNLOCKED',
      hora: '15:00',
      push: false,
      off: 'achievements',
    },
    {
      caso: 'sequência desligada: sequência perdida também',
      tipo: 'STREAK_BROKEN',
      hora: '15:00',
      push: false,
      off: 'streakAtRisk',
    },
    {
      caso: 'outra categoria desligada não afeta',
      tipo: 'WORKOUT_REMINDER',
      hora: '15:00',
      push: true,
      off: 'messages',
    },
    {
      caso: 'alerta do treinador não tem categoria',
      tipo: 'STUDENT_HIGH_RPE',
      hora: '15:00',
      push: true,
    },
    { caso: 'às 22:00 já é silencioso', tipo: 'TRAINER_MESSAGE', hora: '22:00', push: false },
    { caso: 'de madrugada', tipo: 'BADGE_UNLOCKED', hora: '03:30', push: false },
    { caso: 'às 08:00 volta', tipo: 'BADGE_UNLOCKED', hora: '08:00', push: true },
    { caso: '07:59 ainda silencioso', tipo: 'BADGE_UNLOCKED', hora: '07:59', push: false },
  ] as const)('$caso', ({ tipo, hora, push, ...rest }) => {
    const off = 'off' in rest ? rest.off : undefined;
    const p = prefs();
    if (off) p.categories[off] = false;
    expect(shouldNotify(p, tipo, at(hora)).push).toBe(push);
  });

  it('diz o motivo de não enviar', () => {
    const p = prefs();
    p.categories.messages = false;
    expect(shouldNotify(p, 'TRAINER_MESSAGE', at('23:00'))).toEqual({
      push: false,
      reason: 'CATEGORY_OFF',
    });
    expect(shouldNotify(prefs(), 'TRAINER_MESSAGE', at('23:00'))).toEqual({
      push: false,
      reason: 'QUIET_HOURS',
    });
  });

  it('horário silencioso no mesmo dia e sem horário silencioso', () => {
    expect(inQuietHours({ start: '13:00', end: '14:00' }, at('13:30'))).toBe(true);
    expect(inQuietHours({ start: '13:00', end: '14:00' }, at('14:00'))).toBe(false);
    expect(inQuietHours(null, at('03:00'))).toBe(false);
  });
});
