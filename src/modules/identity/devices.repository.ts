import { Injectable } from '@nestjs/common';
import type { Device, DevicePlatform } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

@Injectable()
export class DevicesRepository {
  findByToken(tx: TransactionContext, pushToken: string): Promise<Device | null> {
    return tx.device.findUnique({ where: { pushToken } });
  }

  create(tx: TransactionContext, device: Device): Promise<Device> {
    return tx.device.create({ data: device });
  }

  /** O token é único: outra conta entrando no mesmo aparelho assume a linha. */
  reassign(
    tx: TransactionContext,
    id: string,
    changes: { userId: string; platform: DevicePlatform; appVersion: string; lastSeenAt: Date },
  ): Promise<Device> {
    return tx.device.update({ where: { id }, data: changes });
  }

  /** Apaga o aparelho só se for do usuário; devolve se apagou. */
  async deleteOwned(tx: TransactionContext, userId: string, id: string): Promise<boolean> {
    const { count } = await tx.device.deleteMany({ where: { id, userId } });
    return count > 0;
  }

  findForUsers(tx: TransactionContext, userIds: string[]): Promise<Device[]> {
    return tx.device.findMany({
      where: { userId: { in: userIds } },
      orderBy: { lastSeenAt: 'desc' },
    });
  }

  async deleteTokens(tx: TransactionContext, pushTokens: string[]): Promise<number> {
    const { count } = await tx.device.deleteMany({ where: { pushToken: { in: pushTokens } } });
    return count;
  }

  async deleteAllOf(tx: TransactionContext, userId: string): Promise<number> {
    const { count } = await tx.device.deleteMany({ where: { userId } });
    return count;
  }
}
