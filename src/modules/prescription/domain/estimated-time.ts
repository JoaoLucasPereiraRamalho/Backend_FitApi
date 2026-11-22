import type { PrescribedSession } from './prescribed-session.js';

/** Tempo médio de execução de uma série, sem o descanso (estimativa do servidor, API.md §5). */
export const SECONDS_PER_SET = 40;

/**
 * Tempo estimado da sessão em minutos: séries × tempo médio de execução + descansos entre as
 * séries (o último descanso de cada exercício não conta). Arredondado para cima.
 */
export function estimatedMinutes(session: PrescribedSession): number {
  const seconds = session.items.reduce(
    (total, item) =>
      total + item.sets * SECONDS_PER_SET + Math.max(item.sets - 1, 0) * item.restSeconds,
    0,
  );
  return Math.ceil(seconds / 60);
}
