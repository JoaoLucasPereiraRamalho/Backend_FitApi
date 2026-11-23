import type { Device, DevicePlatform } from '../../../generated/prisma/client.js';
import type { DevicesRepository } from '../devices.repository.js';

/** Tabela devices em memória, com o token único como no PostgreSQL. */
export class InMemoryDevices {
  rows: Device[] = [];

  readonly repository = {
    findByToken: (_tx: unknown, pushToken: string) =>
      Promise.resolve(this.rows.find((row) => row.pushToken === pushToken) ?? null),
    create: (_tx: unknown, device: Device) => {
      if (this.rows.some((row) => row.pushToken === device.pushToken)) {
        return Promise.reject(new Error('push_token duplicado'));
      }
      this.rows.push({ ...device });
      return Promise.resolve({ ...device });
    },
    reassign: (
      _tx: unknown,
      id: string,
      changes: { userId: string; platform: DevicePlatform; appVersion: string; lastSeenAt: Date },
    ) => {
      const row = this.rows.find((item) => item.id === id)!;
      Object.assign(row, changes);
      return Promise.resolve({ ...row });
    },
    deleteOwned: (_tx: unknown, userId: string, id: string) => {
      const before = this.rows.length;
      this.rows = this.rows.filter((row) => !(row.id === id && row.userId === userId));
      return Promise.resolve(this.rows.length < before);
    },
    deleteAllOf: (_tx: unknown, userId: string) => {
      const before = this.rows.length;
      this.rows = this.rows.filter((row) => row.userId !== userId);
      return Promise.resolve(before - this.rows.length);
    },
    findForUsers: (_tx: unknown, userIds: string[]) =>
      Promise.resolve(
        this.rows.filter((row) => userIds.includes(row.userId)).map((row) => ({ ...row })),
      ),
    deleteTokens: (_tx: unknown, tokens: string[]) => {
      const before = this.rows.length;
      this.rows = this.rows.filter((row) => !tokens.includes(row.pushToken));
      return Promise.resolve(before - this.rows.length);
    },
  } as unknown as DevicesRepository;
}
