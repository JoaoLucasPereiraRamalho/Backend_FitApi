const HOUR_MS = 3_600_000;

/** Até quando a sessão finalizada aceita mudança (sessionEditWindowHours, em geral 24 h). */
export function editableUntil(finishedAt: Date, windowHours: number): Date {
  return new Date(finishedAt.getTime() + windowHours * HOUR_MS);
}

/** Sessão em andamento sempre aceita; finalizada, só dentro da janela (limite incluso). */
export function isWithinEditWindow(
  finishedAt: Date | null,
  now: Date,
  windowHours: number,
): boolean {
  return finishedAt === null || now.getTime() <= editableUntil(finishedAt, windowHours).getTime();
}
