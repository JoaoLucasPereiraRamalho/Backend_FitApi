import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import {
  buildPage,
  decodeCursor,
  type PageEnvelope,
  type PageQuery,
} from '../../shared-kernel/http/index.js';
import { IdentityQueries, type UserSummary } from '../identity/index.js';
import { HealthDataAccessRepository } from './health-data-access.repository.js';

const cursorSchema = z.object({ readAt: z.iso.datetime(), id: z.uuid() });

export interface AccessLogItem {
  id: string;
  reader: UserSummary;
  resource: 'ANAMNESIS' | 'BODY_MEASUREMENTS' | 'STUDENT_ATTACHMENT';
  readAt: string;
}

/** O aluno vê quem leu os dados de saúde dele (LGPD, transparência). */
@Injectable()
export class PrivacyService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly accesses: HealthDataAccessRepository,
    private readonly identity: IdentityQueries,
  ) {}

  async accessLog(
    student: AuthenticatedUser,
    query: PageQuery,
  ): Promise<PageEnvelope<AccessLogItem>> {
    const after = query.cursor ? decodeCursor(query.cursor, cursorSchema) : undefined;
    const rows = await this.uow.run((tx) =>
      this.accesses.listForStudent(tx, student.id, {
        after: after && { readAt: new Date(after.readAt), id: after.id },
        limit: query.limit,
      }),
    );
    const readers = await this.identity.getUserSummaries(rows.map((row) => row.readerId));
    return buildPage(
      rows,
      query.limit,
      (row) => ({
        id: row.id,
        reader: readers.get(row.readerId) ?? {
          id: row.readerId,
          name: 'Usuário removido',
          role: 'TRAINER',
        },
        resource: row.resource,
        readAt: row.readAt.toISOString(),
      }),
      (row) => ({ readAt: row.readAt.toISOString(), id: row.id }),
    );
  }
}
