/**
 * Limites estruturais da ficha (RF-W05 e docs/API.md, seção 5). São validação de formato, como
 * o máximo de séries, e não parâmetros de negócio ajustáveis: por isso ficam no código.
 */
export const PRESCRIPTION_LIMITS = {
  nameMaxLength: 120,
  focusMaxLength: 120,
  /** Duração do mesociclo, quando as duas datas existem. */
  minWeeks: 1,
  maxWeeks: 52,
  /** Sessões na rotação: no máximo uma por dia da semana. */
  maxSessions: 7,
  maxItemsPerSession: 30,
  sessionNameMaxLength: 60,
  sessionSubtitleMaxLength: 120,
  minSets: 1,
  maxSets: 20,
  minReps: 1,
  maxReps: 100,
  minRestSeconds: 0,
  maxRestSeconds: 600,
  defaultRestSeconds: 60,
  noteMaxLength: 300,
} as const;

/** Cadência em 4 tempos (excêntrica, pausa, concêntrica, pausa); X é "explosivo". */
export const CADENCE_PATTERN = /^[0-9X]{4}$/;
