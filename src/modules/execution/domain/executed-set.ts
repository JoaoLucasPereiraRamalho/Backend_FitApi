import { EXECUTION_LIMITS as L } from './limits.js';
import type { Issues } from './validation.js';

export interface ExecutedSet {
  /** Vem do aparelho (UUID v7 gerado ao registrar). */
  id: string;
  prescribedItemId: string;
  /** O exercício feito de fato: o prescrito ou o substituto aprovado. */
  exerciseId: string;
  setNumber: number;
  loadKg: number;
  reps: number;
  actualRestSeconds: number | null;
  /** Série além das prescritas, somada ao mesmo item. */
  isExtra: boolean;
  completedAt: Date;
}

const between = (value: number, min: number, max: number) => value >= min && value <= max;

/** Carga 0 a 1000 kg (até 2 casas), repetições 1 a 100, descanso e número da série plausíveis. */
export function checkSet(set: ExecutedSet, issues: Issues): void {
  if (!Number.isFinite(set.loadKg) || !between(set.loadKg, L.minLoadKg, L.maxLoadKg)) {
    issues.add('loadKg', 'range', `Carga de ${L.minLoadKg} a ${L.maxLoadKg} kg.`);
  } else if (Math.round(set.loadKg * 100) !== set.loadKg * 100) {
    issues.add('loadKg', 'precision', 'Carga com no máximo duas casas decimais.');
  }
  if (!Number.isInteger(set.reps) || !between(set.reps, L.minReps, L.maxReps)) {
    issues.add('reps', 'range', `Repetições de ${L.minReps} a ${L.maxReps}.`);
  }
  if (!Number.isInteger(set.setNumber) || !between(set.setNumber, 1, L.maxSetNumber)) {
    issues.add('setNumber', 'range', `Número da série de 1 a ${L.maxSetNumber}.`);
  }
  if (
    set.actualRestSeconds !== null &&
    (!Number.isInteger(set.actualRestSeconds) ||
      !between(set.actualRestSeconds, 0, L.maxRestSeconds))
  ) {
    issues.add('actualRestSeconds', 'range', `Descanso de 0 a ${L.maxRestSeconds} s.`);
  }
}
