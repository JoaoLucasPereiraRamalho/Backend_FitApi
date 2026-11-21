import { Injectable } from '@nestjs/common';
import type { HealthDataAccess, HealthDataResource } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

export interface NewHealthDataAccess {
  id: string;
  studentId: string;
  readerId: string;
  resource: HealthDataResource;
  resourceId: string | null;
  readAt: Date;
}

/** Auditoria de leitura de dados de saúde (LGPD): só recebe inserções. */
@Injectable()
export class HealthDataAccessRepository {
  async record(tx: TransactionContext, entry: NewHealthDataAccess): Promise<void> {
    await tx.healthDataAccess.create({ data: entry });
  }

  /** Mais recentes primeiro; lê `limit + 1` para saber se há próxima página. */
  listForStudent(
    tx: TransactionContext,
    studentId: string,
    options: { after?: { readAt: Date; id: string }; limit: number },
  ): Promise<HealthDataAccess[]> {
    const { after, limit } = options;
    return tx.healthDataAccess.findMany({
      where: {
        studentId,
        ...(after && {
          OR: [{ readAt: { lt: after.readAt } }, { readAt: after.readAt, id: { lt: after.id } }],
        }),
      },
      orderBy: [{ readAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
  }
}
