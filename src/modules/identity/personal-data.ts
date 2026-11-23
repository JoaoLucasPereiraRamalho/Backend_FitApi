/**
 * Porta da exportação de dados (LGPD, art. 18): cada módulo devolve a sua seção com o que é do
 * titular, lendo só as próprias tabelas. Nada de terceiros (anotações do treinador, e-mails de
 * convidados, texto de mensagens do outro lado) e nada secreto (hashes, tokens). Ligada na
 * composição do worker, porque identity está abaixo dos módulos que a implementam.
 */
export interface PersonalDataSource {
  /** Nome da seção no arquivo (ex.: "treinos"). */
  readonly section: string;
  collect(user: { id: string; role: 'TRAINER' | 'STUDENT' }): Promise<unknown>;
  /**
   * Exclusão da conta (LGPD, art. 18, VI): apaga ou anonimiza o que é do titular. Precisa poder
   * rodar de novo: o job repete tudo se cair no meio.
   */
  erase(user: { id: string; role: 'TRAINER' | 'STUDENT' }, now: Date): Promise<void>;
}

export const PERSONAL_DATA_SOURCES = Symbol('PERSONAL_DATA_SOURCES');

export const DATA_EXPORT_REQUESTED = 'DataExportRequested';
export const DATA_EXPORT_QUEUE = 'data-export';
