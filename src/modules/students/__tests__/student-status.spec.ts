import { studentStatus } from '../student-status.js';

const RULES = { activeMaxDays: 3, inactiveAfterDays: 7, highRpeAlertDays: 7 };
// Sábado 21/11/2026, 21h em São Paulo (já domingo 00h em UTC).
const NOW = new Date('2026-11-22T00:00:00Z');
const at = (iso: string) => new Date(iso);

const status = (input: {
  lastWorkoutAt?: string | null;
  lastHighRpeAt?: string | null;
  linkedSince?: string;
  linkActive?: boolean;
  timezone?: string;
}) =>
  studentStatus({
    linkActive: input.linkActive ?? true,
    linkedSince: at(input.linkedSince ?? '2026-08-01T12:00:00Z'),
    lastWorkoutAt: input.lastWorkoutAt ? at(input.lastWorkoutAt) : null,
    lastHighRpeAt: input.lastHighRpeAt ? at(input.lastHighRpeAt) : null,
    now: NOW,
    timezone: input.timezone ?? 'America/Sao_Paulo',
    rules: RULES,
  });

describe('status do aluno (regra única)', () => {
  it.each([
    // [último treino (instante), dias de calendário em São Paulo, status, motivo]
    ['2026-11-21T22:00:00Z', 0, 'ACTIVE', null],
    ['2026-11-18T22:00:00Z', 3, 'ACTIVE', null],
    ['2026-11-17T22:00:00Z', 4, 'ALERT', 'NO_WORKOUT_4_6_DAYS'],
    ['2026-11-15T22:00:00Z', 6, 'ALERT', 'NO_WORKOUT_4_6_DAYS'],
    ['2026-11-14T22:00:00Z', 7, 'INACTIVE', 'NO_WORKOUT_7_DAYS'],
    ['2026-10-01T22:00:00Z', 51, 'INACTIVE', 'NO_WORKOUT_7_DAYS'],
  ])('último treino em %s: %i dias → %s', (lastWorkoutAt, days, expected, reason) => {
    expect(status({ lastWorkoutAt })).toEqual({
      status: expected,
      reason,
      daysWithoutWorkout: days,
    });
  });

  it('conta dias de calendário no fuso do aluno, não 24 h corridas', () => {
    // Treinou na quarta às 23h30 de São Paulo; sábado às 21h são 3 dias de calendário.
    expect(status({ lastWorkoutAt: '2026-11-19T02:30:00Z' }).status).toBe('ACTIVE');
    // Em Tóquio o mesmo instante já é quinta, e "agora" já é domingo: 3 dias também.
    expect(
      status({ lastWorkoutAt: '2026-11-19T02:30:00Z', timezone: 'Asia/Tokyo' }).daysWithoutWorkout,
    ).toBe(3);
  });

  it('RPE 9 ou 10 nos últimos 7 dias acende alerta mesmo treinando em dia', () => {
    expect(
      status({ lastWorkoutAt: '2026-11-21T20:00:00Z', lastHighRpeAt: '2026-11-21T20:00:00Z' }),
    ).toMatchObject({ status: 'ALERT', reason: 'HIGH_RPE' });
    expect(
      status({ lastWorkoutAt: '2026-11-21T20:00:00Z', lastHighRpeAt: '2026-11-14T20:00:00Z' }),
    ).toMatchObject({ status: 'ACTIVE' });
  });

  it('sem nenhum treino conta do vínculo; vínculo encerrado é INACTIVE', () => {
    expect(status({ linkedSince: '2026-11-20T12:00:00Z' })).toMatchObject({ status: 'ACTIVE' });
    expect(status({ linkedSince: '2026-11-10T12:00:00Z' })).toMatchObject({
      status: 'INACTIVE',
      reason: 'NO_WORKOUT_7_DAYS',
    });
    expect(status({ lastWorkoutAt: '2026-11-21T20:00:00Z', linkActive: false })).toMatchObject({
      status: 'INACTIVE',
      reason: 'LINK_ENDED',
    });
  });
});
