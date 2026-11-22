import 'dotenv/config';
import 'reflect-metadata';
import { GAMIFICATION_BACKFILL } from './modules/gamification/index.js';
import { processConfig } from './platform/config/index.js';
import { createJobQueue } from './platform/queue/index.js';

/**
 * Comando administrativo: pede ao worker o backfill da gamificação (todos os alunos ou os ids
 * passados). Só enfileira; o worker faz o trabalho e registra o andamento no log.
 *
 *   pnpm gamification:backfill                # todos os alunos com sessão finalizada
 *   pnpm gamification:backfill <id> [<id>...] # só estes
 */
async function main(): Promise<void> {
  const studentIds = process.argv.slice(2);
  const queue = createJobQueue(processConfig('worker').databaseUrl);
  await queue.start();
  try {
    const jobId = await queue.send(GAMIFICATION_BACKFILL, { studentIds });
    process.stdout.write(
      jobId
        ? `backfill enfileirado (${jobId}) para ${studentIds.length || 'todos os'} aluno(s)\n`
        : 'já existe um backfill esperando na fila\n',
    );
  } finally {
    await queue.stop({ graceful: true });
  }
}

void main();
