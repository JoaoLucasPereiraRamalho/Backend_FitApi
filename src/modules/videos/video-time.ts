const DAY_MS = 86_400_000;
/** UUID v7 de antes disso não veio do IdGenerator da API (ex.: ids fixos dos testes). */
const EARLIEST_V7_MS = Date.UTC(2020, 0, 1);

/**
 * Janela de created_at de um vídeo a partir do próprio id: o UUID v7 leva o instante de criação
 * nos primeiros 48 bits, e o vídeo grava created_at no mesmo momento. Com a janela, a busca por id
 * lê só a partição do mês (ou as duas, na virada). `null` quando o id não é v7.
 */
export function createdAtWindow(id: string): { gte: Date; lt: Date } | null {
  const hex = id.replaceAll('-', '');
  if (hex.length !== 32 || hex[12] !== '7') return null;
  const ms = Number.parseInt(hex.slice(0, 12), 16);
  if (!Number.isFinite(ms) || ms < EARLIEST_V7_MS) return null;
  return { gte: new Date(ms - DAY_MS), lt: new Date(ms + DAY_MS) };
}

/** `AAAA-MM` → [primeiro instante do mês, primeiro do mês seguinte), em UTC como as partições. */
export function monthRange(month: string): { gte: Date; lt: Date } {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number];
  return {
    gte: new Date(Date.UTC(year, monthNumber - 1, 1)),
    lt: new Date(Date.UTC(year, monthNumber, 1)),
  };
}
