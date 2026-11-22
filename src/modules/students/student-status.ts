import { localDateOf } from '../../shared-kernel/time/index.js';

/**
 * Status do aluno (ERS; docs/API.md, carteira): ACTIVE treinou nos últimos `activeMaxDays` dias;
 * ALERT de `activeMaxDays + 1` até `inactiveAfterDays - 1` dias sem treinar, ou com RPE 9 ou 10
 * nos últimos `highRpeAlertDays` dias; INACTIVE com `inactiveAfterDays` dias ou mais. Dias
 * contados no calendário do fuso do aluno; quem nunca treinou conta a partir do vínculo. É a
 * única regra de status: lista, perfil e painel usam esta função.
 */
export type StudentStatus = 'ACTIVE' | 'ALERT' | 'INACTIVE';
export type StudentStatusReason =
  'HIGH_RPE' | 'NO_WORKOUT_4_6_DAYS' | 'NO_WORKOUT_7_DAYS' | 'LINK_ENDED' | null;

export interface StudentStatusRules {
  activeMaxDays: number;
  inactiveAfterDays: number;
  highRpeAlertDays: number;
}

export interface StudentStatusResult {
  status: StudentStatus;
  reason: StudentStatusReason;
  /** Dias de calendário sem treinar (desde o vínculo, se nunca treinou). */
  daysWithoutWorkout: number;
}

const DAY_MS = 86_400_000;
const calendarDays = (from: Date, to: Date, timezone: string) =>
  Math.round(
    (Date.parse(`${localDateOf(to, timezone)}T00:00:00Z`) -
      Date.parse(`${localDateOf(from, timezone)}T00:00:00Z`)) /
      DAY_MS,
  );

export function studentStatus(input: {
  linkActive: boolean;
  linkedSince: Date;
  lastWorkoutAt: Date | null;
  lastHighRpeAt: Date | null;
  now: Date;
  timezone: string;
  rules: StudentStatusRules;
}): StudentStatusResult {
  const reference = input.lastWorkoutAt ?? input.linkedSince;
  const days = Math.max(0, calendarDays(reference, input.now, input.timezone));
  if (!input.linkActive)
    return { status: 'INACTIVE', reason: 'LINK_ENDED', daysWithoutWorkout: days };
  if (days >= input.rules.inactiveAfterDays) {
    return { status: 'INACTIVE', reason: 'NO_WORKOUT_7_DAYS', daysWithoutWorkout: days };
  }
  const highRpe =
    input.lastHighRpeAt !== null &&
    calendarDays(input.lastHighRpeAt, input.now, input.timezone) < input.rules.highRpeAlertDays;
  if (highRpe) return { status: 'ALERT', reason: 'HIGH_RPE', daysWithoutWorkout: days };
  if (days > input.rules.activeMaxDays) {
    return { status: 'ALERT', reason: 'NO_WORKOUT_4_6_DAYS', daysWithoutWorkout: days };
  }
  return { status: 'ACTIVE', reason: null, daysWithoutWorkout: days };
}

/** RPE a partir do qual a sessão acende o alerta (9 ou 10, ERS). */
export const HIGH_RPE_MIN = 9;
