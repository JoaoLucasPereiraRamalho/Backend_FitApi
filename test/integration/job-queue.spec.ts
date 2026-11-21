import 'dotenv/config';
import { loadConfig } from '../../src/platform/config/index.js';
import { createJobQueue, JobScheduler, type RecurringJob } from '../../src/platform/queue/index.js';

/** pg-boss de verdade no PostgreSQL: o agendamento existe e o manipulador recebe o job. */
describe('fila de jobs (pg-boss + PostgreSQL)', () => {
  const config = loadConfig(process.env);

  it('cria a fila, agenda o cron e executa o job quando ele chega', async () => {
    const queue = createJobQueue(config.databaseUrl);
    let runs = 0;
    const job: RecurringJob = {
      name: 'integration-probe',
      cron: '*/5 * * * *',
      run: () => Promise.resolve(++runs),
    };
    const scheduler = new JobScheduler(queue, [job]);

    await scheduler.onApplicationBootstrap();
    try {
      expect(await queue.getQueue(job.name)).toMatchObject({ name: job.name });
      // Sem esperar o próximo minuto do cron: o mesmo manipulador atende um envio avulso.
      const sender = createJobQueue(config.databaseUrl);
      await sender.start();
      await sender.send(job.name);
      await sender.stop();
      await vi.waitFor(() => expect(runs).toBe(1), { timeout: 15_000, interval: 250 });
    } finally {
      await scheduler.onApplicationShutdown();
    }
  }, 30_000);
});
