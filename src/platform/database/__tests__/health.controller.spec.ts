import type { Mock } from 'vitest';
import { FixedClock } from '../../clock-and-ids/index.js';
import {
  DATABASE_CHECK_TIMEOUT_MS,
  HealthController,
  type StatusSettable,
} from '../health.controller.js';
import type { PrismaService } from '../prisma.service.js';

function makeController(queryRaw: Mock) {
  const prisma = { $queryRaw: queryRaw } as unknown as PrismaService;
  return new HealthController(prisma, new FixedClock('2026-11-12T14:03:22Z'));
}

function fakeResponse() {
  const status = vi.fn();
  return { res: { status } as StatusSettable, status };
}

describe('HealthController', () => {
  describe('liveness', () => {
    it('responde ok sem consultar o banco', () => {
      const queryRaw = vi.fn();
      expect(makeController(queryRaw).live()).toEqual({
        status: 'ok',
        checkedAt: '2026-11-12T14:03:22.000Z',
      });
      expect(queryRaw).not.toHaveBeenCalled();
    });
  });

  describe('readiness', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('responde ok quando o banco responde', async () => {
      const { res, status } = fakeResponse();
      const result = await makeController(vi.fn().mockResolvedValue([1])).ready(res);
      expect(result).toEqual({
        status: 'ok',
        checks: { database: 'ok' },
        checkedAt: '2026-11-12T14:03:22.000Z',
      });
      expect(status).not.toHaveBeenCalled();
    });

    it('responde 503 e down quando o banco falha', async () => {
      const { res, status } = fakeResponse();
      const result = await makeController(vi.fn().mockRejectedValue(new Error('offline'))).ready(
        res,
      );
      expect(result.status).toBe('down');
      expect(status).toHaveBeenCalledWith(503);
    });

    it('responde 503 quando o banco não responde dentro do limite', async () => {
      vi.useFakeTimers();
      const { res, status } = fakeResponse();
      const pending = makeController(vi.fn().mockReturnValue(new Promise(() => {}))).ready(res);

      await vi.advanceTimersByTimeAsync(DATABASE_CHECK_TIMEOUT_MS);

      expect((await pending).checks.database).toBe('down');
      expect(status).toHaveBeenCalledWith(503);
    });
  });
});
