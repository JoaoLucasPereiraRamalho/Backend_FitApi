/** Ficha publicada para o aluno; quem consome lê o resto pela interface pública. */
export const MESOCYCLE_ACTIVATED = 'MesocycleActivated';

export interface MesocycleActivatedPayload {
  [key: string]: string | null;
  mesocycleId: string;
  studentId: string;
  ownerId: string;
  /** Ficha ativa anterior, arquivada na mesma transação. */
  archivedMesocycleId: string | null;
}
