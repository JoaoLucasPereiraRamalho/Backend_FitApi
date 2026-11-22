import { isValidSet, type PerformedSet } from './performed-set.js';

/** Parâmetros da RN03 (system_settings): mínimo de execuções, janela e teto de repetições. */
export interface OneRmRules {
  minExecutions: number;
  windowDays: number;
  maxReps: number;
}

/**
 * Epley: carga × (1 + repetições / 30). Com 1 repetição, a própria carga já é a máxima. Fora das
 * regras (carga inválida, repetições acima do teto), null: nunca um número inventado.
 */
export function estimate1RM(loadKg: number, reps: number, maxReps: number): number | null {
  if (!isValidSet({ loadKg, reps }) || loadKg === 0 || reps > maxReps) return null;
  const value = reps === 1 ? loadKg : loadKg * (1 + reps / 30);
  return Math.round(value * 10) / 10;
}

export interface OneRmEstimate {
  valueKg: number | null;
  reason: 'INSUFFICIENT_DATA' | null;
  /** A série que deu o valor (data-base da estimativa). */
  basedOn: { localDate: string; loadKg: number; reps: number } | null;
  validExecutions: number;
  requiredExecutions: number;
  /** Quantos treinos com o exercício faltam para haver estimativa. */
  missingExecutions: number;
}

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/**
 * 1RM estimado de um exercício (RN03): conta as execuções válidas (sessões com ao menos uma série
 * de até `maxReps` repetições e carga > 0) nos últimos `windowDays` dias até `today`; com menos de
 * `minExecutions`, não há estimativa. Com base suficiente, é o maior Epley entre essas séries.
 */
export function oneRepMax(
  sets: readonly PerformedSet[],
  today: string,
  rules: OneRmRules,
): OneRmEstimate {
  const eligible = sets.filter((set) => {
    const age = daysBetween(set.localDate, today);
    return (
      age >= 0 &&
      age < rules.windowDays &&
      estimate1RM(set.loadKg, set.reps, rules.maxReps) !== null
    );
  });
  const validExecutions = new Set(eligible.map((set) => set.sessionId)).size;
  const missingExecutions = Math.max(0, rules.minExecutions - validExecutions);
  const base = {
    validExecutions,
    requiredExecutions: rules.minExecutions,
    missingExecutions,
  };
  if (missingExecutions > 0) {
    return { valueKg: null, reason: 'INSUFFICIENT_DATA', basedOn: null, ...base };
  }
  let best: { value: number; set: PerformedSet } | null = null;
  for (const set of eligible) {
    const value = estimate1RM(set.loadKg, set.reps, rules.maxReps) ?? 0;
    if (
      !best ||
      value > best.value ||
      (value === best.value && set.localDate > best.set.localDate)
    ) {
      best = { value, set };
    }
  }
  return {
    valueKg: best?.value ?? null,
    reason: best ? null : 'INSUFFICIENT_DATA',
    basedOn: best
      ? { localDate: best.set.localDate, loadKg: best.set.loadKg, reps: best.set.reps }
      : null,
    ...base,
  };
}
