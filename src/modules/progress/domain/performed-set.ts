/** Série executada como o progress a lê (sessões finalizadas e não excluídas). */
export interface PerformedSet {
  sessionId: string;
  /** Dia local do aluno em que a sessão começou (AAAA-MM-DD). */
  localDate: string;
  exerciseId: string;
  loadKg: number;
  reps: number;
  isExtra: boolean;
}

/** Só entra série com carga ≥ 0 e pelo menos uma repetição; o resto é ignorado, nunca corrigido. */
export function isValidSet(set: Pick<PerformedSet, 'loadKg' | 'reps'>): boolean {
  return (
    Number.isFinite(set.loadKg) && set.loadKg >= 0 && Number.isInteger(set.reps) && set.reps >= 1
  );
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Volume = Σ (carga × repetições) das séries válidas, extras inclusive (peso corporal soma 0). */
export function volumeKg(sets: readonly Pick<PerformedSet, 'loadKg' | 'reps'>[]): number {
  return round2(sets.filter(isValidSet).reduce((sum, set) => sum + set.loadKg * set.reps, 0));
}

/**
 * Melhor série: a de maior carga; empate, a de mais repetições. Só peso corporal (carga 0): a de
 * mais repetições. Nenhuma válida: null.
 */
export function bestSet<T extends Pick<PerformedSet, 'loadKg' | 'reps'>>(
  sets: readonly T[],
): T | null {
  return sets
    .filter(isValidSet)
    .reduce<T | null>(
      (best, set) =>
        !best || set.loadKg > best.loadKg || (set.loadKg === best.loadKg && set.reps > best.reps)
          ? set
          : best,
      null,
    );
}

export interface DatedValue {
  localDate: string;
  value: number;
}

/** Carga máxima por dia local, em ordem de data. */
export function maxLoadByDate(sets: readonly PerformedSet[]): DatedValue[] {
  const byDate = new Map<string, number>();
  for (const set of sets.filter(isValidSet)) {
    byDate.set(set.localDate, Math.max(byDate.get(set.localDate) ?? 0, set.loadKg));
  }
  return [...byDate]
    .map(([localDate, value]) => ({ localDate, value }))
    .sort((a, b) => a.localDate.localeCompare(b.localDate));
}

/** Volume por dia local, em ordem de data. */
export function volumeByDate(sets: readonly PerformedSet[]): DatedValue[] {
  const byDate = new Map<string, PerformedSet[]>();
  for (const set of sets) byDate.set(set.localDate, [...(byDate.get(set.localDate) ?? []), set]);
  return [...byDate]
    .map(([localDate, daySets]) => ({ localDate, value: volumeKg(daySets) }))
    .sort((a, b) => a.localDate.localeCompare(b.localDate));
}
