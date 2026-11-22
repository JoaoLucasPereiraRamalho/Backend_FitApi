/** Volume da sessão: soma de carga × repetições de todas as séries, em kg, com 2 casas. */
export function sessionVolumeKg(sets: readonly { loadKg: number; reps: number }[]): number {
  const total = sets.reduce((sum, set) => sum + set.loadKg * set.reps, 0);
  return Math.round(total * 100) / 100;
}
