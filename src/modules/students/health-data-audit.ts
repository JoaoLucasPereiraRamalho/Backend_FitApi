import { Inject, Injectable } from '@nestjs/common';
import type { HealthDataResource } from '../../generated/prisma/client.js';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import type { TransactionContext } from '../../platform/database/index.js';
import { HealthDataAccessRepository } from './health-data-access.repository.js';

/** Registra quem leu qual dado de saúde de qual aluno e quando, na mesma transação da leitura. */
@Injectable()
export class HealthDataAudit {
  constructor(
    private readonly accesses: HealthDataAccessRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  recordRead(
    tx: TransactionContext,
    read: {
      studentId: string;
      readerId: string;
      resource: HealthDataResource;
      resourceId?: string | null;
    },
  ): Promise<void> {
    return this.accesses.record(tx, {
      id: this.ids.next(),
      studentId: read.studentId,
      readerId: read.readerId,
      resource: read.resource,
      resourceId: read.resourceId ?? null,
      readAt: this.clock.now(),
    });
  }
}
