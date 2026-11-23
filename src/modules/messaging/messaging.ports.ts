/**
 * Nome e papel de quem conversa, lidos de identity sem messaging importá-lo (matriz da
 * ESTRUTURA.md): a composição em app-ports.module.ts liga a consulta pública.
 */
export interface ParticipantDirectory {
  summariesOf(
    userIds: string[],
  ): Promise<Map<string, { id: string; name: string; role: 'TRAINER' | 'STUDENT' }>>;
}

export const PARTICIPANT_DIRECTORY = Symbol('PARTICIPANT_DIRECTORY');
