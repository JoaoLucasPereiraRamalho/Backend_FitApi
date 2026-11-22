/**
 * Fila de job sob demanda (chega por `send`, não pelo cron). Política `stately` com
 * `singletonKey`: por chave, no máximo um job esperando e um rodando, então dois pedidos para o
 * mesmo aluno não rodam ao mesmo tempo e pedidos repetidos se juntam. Depois das retentativas o
 * job vai para a fila `<nome>-failed` (dead letter), para análise.
 */
export interface QueueDefinition {
  /** Nome da fila no pg-boss (kebab-case). */
  readonly name: string;
  readonly retryLimit: number;
  /** Espera antes da primeira retentativa, em segundos; dobra a cada tentativa. */
  readonly retryDelaySeconds: number;
}

/** Fila com manipulador no worker. O pg-boss entrega pelo menos uma vez: precisa ser idempotente. */
export interface QueuedJob extends QueueDefinition {
  run(data: unknown): Promise<unknown>;
}

export const QUEUE_DEFINITIONS = Symbol('QUEUE_DEFINITIONS');

export const deadLetterOf = (name: string) => `${name}-failed`;

export const isQueuedJob = (queue: QueueDefinition): queue is QueuedJob =>
  typeof (queue as Partial<QueuedJob>).run === 'function';

/** Enfileira um job sob demanda. Devolve null quando já há um igual esperando (mesma chave). */
export interface JobSender {
  send(
    name: string,
    data: Record<string, string | number | boolean | null>,
    options?: { singletonKey?: string },
  ): Promise<string | null>;
}

export const JOB_SENDER = Symbol('JOB_SENDER');
