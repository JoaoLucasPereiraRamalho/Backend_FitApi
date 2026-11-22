import { FixedClock, SequentialIdGenerator } from '../../clock-and-ids/index.js';
import type { TransactionContext } from '../../database/index.js';
import { OutboxWriter } from '../outbox.js';

describe('OutboxWriter', () => {
  it('grava o evento com id, tipo, fatos e instante na transação recebida', async () => {
    const create = vi.fn(() => Promise.resolve());
    const tx = { outboxEvent: { create } } as unknown as TransactionContext;
    const now = new Date('2026-11-22T12:00:00Z');
    const writer = new OutboxWriter(new FixedClock(now), new SequentialIdGenerator(['ev-1']));

    const id = await writer.append(tx, {
      type: 'MesocycleActivated',
      payload: { mesocycleId: 'm1' },
    });

    expect(id).toBe('ev-1');
    expect(create).toHaveBeenCalledWith({
      data: {
        id: 'ev-1',
        type: 'MesocycleActivated',
        payload: { mesocycleId: 'm1' },
        occurredAt: now,
      },
    });
  });
});
