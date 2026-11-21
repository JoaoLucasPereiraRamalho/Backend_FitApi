import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError, ValidationError } from '../../shared-kernel/errors/index.js';
import { buildPage, decodeCursor, type PageEnvelope } from '../../shared-kernel/http/index.js';
import { LinkingQueries } from '../linking/index.js';
import {
  toBodyMeasurementResponse,
  type BodyMeasurementResponse,
} from './body-measurement.mapper.js';
import { BodyMeasurementsRepository } from './body-measurements.repository.js';
import { HealthDataAudit } from './health-data-audit.js';
import type {
  CreateBodyMeasurementInput,
  ListBodyMeasurementsQuery,
} from './schemas/body-measurements.schema.js';

const cursorSchema = z.object({ measuredAt: z.iso.datetime(), id: z.uuid() });
/** Tolerância para relógio do aparelho um pouco adiantado. */
const FUTURE_TOLERANCE_MS = 5 * 60_000;

/** Peso e medidas do aluno (dado pessoal sensível); leitura pelo treinador é auditada. */
@Injectable()
export class BodyMeasurementsService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly measurements: BodyMeasurementsRepository,
    private readonly linking: LinkingQueries,
    private readonly audit: HealthDataAudit,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async create(
    student: AuthenticatedUser,
    input: CreateBodyMeasurementInput,
  ): Promise<BodyMeasurementResponse> {
    const now = this.clock.now();
    const measuredAt = new Date(input.measuredAt);
    if (measuredAt.getTime() > now.getTime() + FUTURE_TOLERANCE_MS) {
      throw new ValidationError([
        { field: 'measuredAt', rule: 'past', message: 'A medida não pode estar no futuro.' },
      ]);
    }
    const row = await this.uow.run((tx) =>
      this.measurements.create(tx, {
        id: this.ids.next(),
        studentId: student.id,
        measuredAt,
        weightKg: input.weightKg,
        bodyFatPercent: input.bodyFatPercent ?? null,
        waistCm: input.waistCm ?? null,
        armCm: input.armCm ?? null,
        thighCm: input.thighCm ?? null,
        createdAt: now,
      }),
    );
    return toBodyMeasurementResponse(row);
  }

  listMine(
    student: AuthenticatedUser,
    query: ListBodyMeasurementsQuery,
  ): Promise<PageEnvelope<BodyMeasurementResponse>> {
    return this.page(student.id, query);
  }

  /** Treinador vinculado; a leitura entra no registro de acessos do aluno. */
  async listForTrainer(
    trainer: AuthenticatedUser,
    studentId: string,
    query: ListBodyMeasurementsQuery,
  ): Promise<PageEnvelope<BodyMeasurementResponse>> {
    await this.linking.assertTrainerOwnsStudent(trainer.id, studentId);
    return this.page(studentId, query, trainer.id);
  }

  async remove(student: AuthenticatedUser, measurementId: string): Promise<void> {
    const removed = await this.uow.run((tx) =>
      this.measurements.deleteOwned(tx, measurementId, student.id),
    );
    if (!removed) throw new NotFoundError();
  }

  private async page(
    studentId: string,
    query: ListBodyMeasurementsQuery,
    readerId?: string,
  ): Promise<PageEnvelope<BodyMeasurementResponse>> {
    const after = query.cursor ? decodeCursor(query.cursor, cursorSchema) : undefined;
    const rows = await this.uow.run(async (tx) => {
      if (readerId) {
        await this.audit.recordRead(tx, { studentId, readerId, resource: 'BODY_MEASUREMENTS' });
      }
      return this.measurements.list(tx, studentId, {
        from: query.from ? new Date(query.from) : undefined,
        to: query.to ? new Date(query.to) : undefined,
        after: after && { measuredAt: new Date(after.measuredAt), id: after.id },
        limit: query.limit,
      });
    });
    return buildPage(rows, query.limit, toBodyMeasurementResponse, (row) => ({
      measuredAt: row.measuredAt.toISOString(),
      id: row.id,
    }));
  }
}
