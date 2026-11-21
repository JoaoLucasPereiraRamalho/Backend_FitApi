/**
 * Job periódico do worker. Recebe só o que precisa por injeção, lê o estado do banco ao rodar e
 * precisa ser idempotente: o pg-boss entrega pelo menos uma vez.
 */
export interface RecurringJob {
  /** Nome da fila no pg-boss (kebab-case, ex.: files-cleanup). */
  readonly name: string;
  /** Expressão cron avaliada em UTC. */
  readonly cron: string;
  run(): Promise<unknown>;
}

export const RECURRING_JOBS = Symbol('RECURRING_JOBS');
