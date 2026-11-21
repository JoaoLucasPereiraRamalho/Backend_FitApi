import { JobScheduler } from '../job-scheduler.js';
import type { JobQueue } from '../job-queue.js';
import type { RecurringJob } from '../recurring-job.js';

/** pg-boss falso: guarda filas, agendas e manipuladores. */
function fakeQueue() {
  const queues = new Set<string>(['ja-existe']);
  const schedules: { name: string; cron: string; tz?: string }[] = [];
  const handlers = new Map<string, () => Promise<unknown>>();
  const calls: string[] = [];
  const queue = {
    on: vi.fn(),
    start: vi.fn(() => Promise.resolve(calls.push('start'))),
    stop: vi.fn(() => Promise.resolve(void calls.push('stop'))),
    getQueue: (name: string) => Promise.resolve(queues.has(name) ? { name } : null),
    createQueue: vi.fn((name: string) => Promise.resolve(void queues.add(name))),
    schedule: (name: string, cron: string, _data: unknown, options?: { tz?: string }) =>
      Promise.resolve(void schedules.push({ name, cron, tz: options?.tz })),
    work: (name: string, handler: () => Promise<unknown>) => {
      handlers.set(name, handler);
      return Promise.resolve(name);
    },
  };
  return { queue: queue as unknown as JobQueue, raw: queue, queues, schedules, handlers, calls };
}

const job = (name: string, run = vi.fn(() => Promise.resolve(0))): RecurringJob => ({
  name,
  cron: '0 * * * *',
  run,
});

describe('JobScheduler', () => {
  it('sobe a fila, cria só as filas que faltam, agenda em UTC e liga o manipulador', async () => {
    const fake = fakeQueue();
    const run = vi.fn(() => Promise.resolve(3));
    const scheduler = new JobScheduler(fake.queue, [job('files-cleanup', run), job('ja-existe')]);

    await scheduler.onApplicationBootstrap();

    expect(fake.calls[0]).toBe('start');
    expect(fake.raw.createQueue).toHaveBeenCalledTimes(1);
    expect(fake.raw.createQueue).toHaveBeenCalledWith('files-cleanup');
    expect(fake.schedules).toEqual([
      { name: 'files-cleanup', cron: '0 * * * *', tz: 'UTC' },
      { name: 'ja-existe', cron: '0 * * * *', tz: 'UTC' },
    ]);
    await fake.handlers.get('files-cleanup')?.();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('ao desligar, para o pg-boss esperando os jobs em andamento', async () => {
    const fake = fakeQueue();
    const scheduler = new JobScheduler(fake.queue, []);

    await scheduler.onApplicationShutdown();

    expect(fake.raw.stop).toHaveBeenCalledWith({ graceful: true });
  });
});
