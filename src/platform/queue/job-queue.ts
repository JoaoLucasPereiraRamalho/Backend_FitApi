import { PgBoss } from 'pg-boss';

/** O pg-boss guarda as filas no schema próprio, separado das tabelas do Prisma. */
export const QUEUE_SCHEMA = 'pgboss';

export const JOB_QUEUE = Symbol('JOB_QUEUE');

/** O que o worker usa do pg-boss; nos testes entra um falso com o mesmo formato. */
export type JobQueue = Pick<
  PgBoss,
  | 'start'
  | 'stop'
  | 'getQueue'
  | 'createQueue'
  | 'updateQueue'
  | 'schedule'
  | 'work'
  | 'send'
  | 'on'
>;

export function createJobQueue(connectionString: string): JobQueue {
  return new PgBoss({ connectionString, schema: QUEUE_SCHEMA });
}
