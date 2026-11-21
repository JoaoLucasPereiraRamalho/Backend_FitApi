import { localDateOf } from '../../shared-kernel/time/index.js';

/** Idade completa em anos no dia local do aluno; `null` sem data de nascimento. */
export function ageOn(birthDate: string | null, now: Date, timezone: string): number | null {
  if (!birthDate) return null;
  const today = localDateOf(now, timezone);
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  const hadBirthday = tm > bm || (tm === bm && td >= bd);
  return ty - by - (hadBirthday ? 0 : 1);
}
