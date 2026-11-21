import { Injectable } from '@nestjs/common';
import type { BodyMeasurement } from '../../generated/prisma/client.js';
import type { TransactionContext } from '../../platform/database/index.js';

export interface NewBodyMeasurement {
  id: string;
  studentId: string;
  measuredAt: Date;
  weightKg: number;
  bodyFatPercent: number | null;
  waistCm: number | null;
  armCm: number | null;
  thighCm: number | null;
  createdAt: Date;
}

@Injectable()
export class BodyMeasurementsRepository {
  create(tx: TransactionContext, measurement: NewBodyMeasurement): Promise<BodyMeasurement> {
    return tx.bodyMeasurement.create({ data: measurement });
  }

  /** Mais recentes primeiro, no período; lê `limit + 1` para saber se há próxima página. */
  list(
    tx: TransactionContext,
    studentId: string,
    options: { from?: Date; to?: Date; after?: { measuredAt: Date; id: string }; limit: number },
  ): Promise<BodyMeasurement[]> {
    const { from, to, after, limit } = options;
    return tx.bodyMeasurement.findMany({
      where: {
        studentId,
        ...((from || to) && { measuredAt: { ...(from && { gte: from }), ...(to && { lte: to }) } }),
        ...(after && {
          OR: [
            { measuredAt: { lt: after.measuredAt } },
            { measuredAt: after.measuredAt, id: { lt: after.id } },
          ],
        }),
      },
      orderBy: [{ measuredAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
  }

  /** Medida mais recente: o peso dela é a "última medida" do resumo do aluno. */
  findLatest(tx: TransactionContext, studentId: string): Promise<BodyMeasurement | null> {
    return tx.bodyMeasurement.findFirst({
      where: { studentId },
      orderBy: [{ measuredAt: 'desc' }, { id: 'desc' }],
    });
  }

  /** Só apaga do próprio aluno; devolve false se não era dele ou não existe. */
  async deleteOwned(tx: TransactionContext, id: string, studentId: string): Promise<boolean> {
    const { count } = await tx.bodyMeasurement.deleteMany({ where: { id, studentId } });
    return count > 0;
  }
}
