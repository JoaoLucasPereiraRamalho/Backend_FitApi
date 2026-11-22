/** Limites da execução (docs/API.md, seção 6; ERS). Parâmetros de negócio ficam em system_settings. */
export const EXECUTION_LIMITS = {
  minLoadKg: 0,
  maxLoadKg: 1000,
  minReps: 1,
  maxReps: 100,
  /** Esforço percebido (RPE) de 1 a 10. */
  minRpe: 1,
  maxRpe: 10,
  maxSetNumber: 50,
  maxRestSeconds: 3600,
  noteMaxLength: 500,
  /** Tolerância para o relógio do aparelho adiantado em relação ao servidor. */
  clockSkewMinutes: 10,
} as const;
