import { remainingDaysInWeek } from '../../../shared-kernel/time/index.js';
import type { LocalDate } from '../../../shared-kernel/types/index.js';

/**
 * Sequência em risco (docs/API.md, seção 8): há sequência ativa, a meta da semana ainda não foi
 * batida e os dias que restam na semana, contando hoje, são exatamente os treinos que faltam. É a
 * última chance: um dia sem treino e a semana não fecha.
 */
export function streakAtRisk(input: {
  currentStreak: number;
  trainedDays: number;
  goalDays: number;
  today: LocalDate;
}): { atRisk: boolean; missingDays: number } {
  const missingDays = Math.max(0, input.goalDays - input.trainedDays);
  const atRisk =
    input.currentStreak > 0 && missingDays > 0 && remainingDaysInWeek(input.today) === missingDays;
  return { atRisk, missingDays };
}

/** Horário silencioso que pode atravessar a meia-noite (ex.: 22 às 8). */
export function isQuietHour(hour: number, quiet: { startHour: number; endHour: number }): boolean {
  if (quiet.startHour === quiet.endHour) return false;
  return quiet.startHour < quiet.endHour
    ? hour >= quiet.startHour && hour < quiet.endHour
    : hour >= quiet.startHour || hour < quiet.endHour;
}
