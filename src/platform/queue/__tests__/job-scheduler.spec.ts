import { JobScheduler } from '../job-scheduler.js';
import type { JobQueue } from '../job-queue.js';
import type { RecurringJob } from '../recurring-job.js';

/** pg-boss falso: guarda filas, agendas e manipuladores. */
function fakeQueue() {
  const queues = new Set<string>(['ja-existe']);
  const schedules: { name: string; cron: string; tz?: string }[] = [];
  const handlers = new Map<string, (batch?: { data: unknown }[]) => Promise<unknown>>();
  const calls: string[] = [];
  const queue = {
    on: vi.fn(),
    start: vi.fn(() => Promise.resolve(calls.push('start'))),
    stop: vi.fn(() => Promise.resolve(void calls.push('stop'))),
    getQueue: (name: string) => Promise.resolve(queues.has(name) ? { name } : null),
    createQueue: vi.fn((name: string, _options?: unknown) =>
      Promise.resolve(void queues.add(name)),
    ),
    updateQueue: vi.fn(() => Promise.resolve()),
    schedule: (name: string, cron: string, _data: unknown, options?: { tz?: string }) =>
      Promise.resolve(void schedules.push({ name, cron, tz: options?.tz })),
    work: (name: string, handler: (batch?: { data: unknown }[]) => Promise<unknown>) => {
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

  it('cria a fila sob demanda com dead letter, retentativa e um job por chave por vez', async () => {
    const fake = fakeQueue();
    const run = vi.fn(() => Promise.resolve());
    const declared = { name: 'so-declarada', retryLimit: 3, retryDelaySeconds: 10 };
    const worked = { name: 'com-manipulador', retryLimit: 5, retryDelaySeconds: 30, run };
    const scheduler = new JobScheduler(fake.queue, [], [declared, worked]);

    await scheduler.onApplicationBootstrap();

    expect(fake.raw.createQueue).toHaveBeenCalledWith('so-declarada-failed');
    expect(fake.raw.createQueue).toHaveBeenCalledWith('so-declarada', {
      policy: 'stately',
      retryLimit: 3,
      retryDelay: 10,
      retryBackoff: true,
      deadLetter: 'so-declarada-failed',
    });
    expect(fake.handlers.has('so-declarada')).toBe(false);
    await fake.handlers.get('com-manipulador')?.([{ data: { studentId: 'a' } }, { data: 2 }]);
    expect(run.mock.calls).toEqual([[{ studentId: 'a' }], [2]]);
  });

  it('fila sob demanda que já existe só tem as opções atualizadas', async () => {
    const fake = fakeQueue();
    const scheduler = new JobScheduler(
      fake.queue,
      [],
      [{ name: 'ja-existe', retryLimit: 2, retryDelaySeconds: 5 }],
    );

    await scheduler.onApplicationBootstrap();

    expect(fake.raw.createQueue).toHaveBeenCalledTimes(1);
    expect(fake.raw.updateQueue).toHaveBeenCalledWith('ja-existe', {
      retryLimit: 2,
      retryDelay: 5,
      retryBackoff: true,
      deadLetter: 'ja-existe-failed',
    });
  });

  it('ao desligar, para o pg-boss esperando os jobs em andamento', async () => {
    const fake = fakeQueue();
    const scheduler = new JobScheduler(fake.queue, []);

    await scheduler.onApplicationShutdown();

    expect(fake.raw.stop).toHaveBeenCalledWith({ graceful: true });
  });
});
