/**
 * Status PROVISÓRIO do aluno (Sprint 3): ativo enquanto houver vínculo e o aluno tiver acessado o
 * app nos últimos `inactiveAfterDays` dias (contando do vínculo, para quem acabou de entrar).
 *
 * TODO(sprint-6): trocar pela regra definitiva da ERS, por treino executado (ACTIVE treinou nos
 * últimos 3 dias, ALERT de 4 a 6 dias ou RPE alto, INACTIVE com 7 dias ou mais), calculada em
 * progress a partir das sessões. Esta função some quando ela existir.
 */
export type ProvisionalStatus = 'ACTIVE' | 'INACTIVE';

const DAY_MS = 86_400_000;

export function provisionalStudentStatus(input: {
  linkActive: boolean;
  linkedSince: Date;
  lastAccessAt: Date | null;
  now: Date;
  inactiveAfterDays: number;
}): ProvisionalStatus {
  if (!input.linkActive) return 'INACTIVE';
  const lastSeen = Math.max(input.lastAccessAt?.getTime() ?? 0, input.linkedSince.getTime());
  return input.now.getTime() - lastSeen > input.inactiveAfterDays * DAY_MS ? 'INACTIVE' : 'ACTIVE';
}
