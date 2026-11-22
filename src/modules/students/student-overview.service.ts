import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../platform/clock-and-ids/index.js';
import { FIELD_CIPHER, type FieldCipher } from '../../platform/crypto/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import { localDateOf } from '../../shared-kernel/time/index.js';
import { IdentityQueries, type StudentCard } from '../identity/index.js';
import { LinkingQueries } from '../linking/index.js';
import { painAlerts } from './anamnesis.mapper.js';
import { AnamnesisRepository } from './anamnesis.repository.js';
import { revealContent } from './anamnesis-storage.js';
import { BodyMeasurementsRepository } from './body-measurements.repository.js';
import { HealthDataAudit } from './health-data-audit.js';
import { ageOn } from './student-age.js';
import { StudentRoster } from './student-roster.js';
import type { StudentStatus, StudentStatusReason } from './student-status.js';

export interface StudentOverviewResponse {
  id: string;
  name: string;
  age: number | null;
  heightCm: number | null;
  goal: string | null;
  level: StudentCard['level'];
  status: StudentStatus;
  statusReason: StudentStatusReason;
  lastWorkoutAt: string | null;
  lastAccessAt: string | null;
  link: { since: string };
  latestMeasurement: { weightKg: number; measuredAt: string } | null;
  anamnesisSummary: { hasAnamnesis: boolean; painAlerts: string[]; updatedAt: string | null };
  /** Ficha ativa (Sprint 4) e última sessão (Sprint 5): null até os módulos existirem. */
  activeMesocycle: null;
  lastSession: null;
}

/**
 * Cabeçalho e aba Visão geral do perfil do aluno. As dores atuais (da anamnese) e a última medida
 * são dados de saúde: quando aparecem, a leitura entra no registro de acessos do aluno.
 */
@Injectable()
export class StudentOverviewService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly identity: IdentityQueries,
    private readonly linking: LinkingQueries,
    private readonly anamneses: AnamnesisRepository,
    private readonly measurements: BodyMeasurementsRepository,
    private readonly audit: HealthDataAudit,
    private readonly roster: StudentRoster,
    @Inject(FIELD_CIPHER) private readonly cipher: FieldCipher,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async overview(trainer: AuthenticatedUser, studentId: string): Promise<StudentOverviewResponse> {
    const since = await this.linking.activeLinkSince(trainer.id, studentId);
    const student = since
      ? (await this.identity.getStudentCards([studentId])).get(studentId)
      : null;
    if (!since || !student) throw new NotFoundError();

    const { anamnesis, latest } = await this.uow.run(async (tx) => {
      const current = await this.anamneses.findCurrent(tx, studentId);
      const measurement = await this.measurements.findLatest(tx, studentId);
      if (current) {
        await this.audit.recordRead(tx, { studentId, readerId: trainer.id, resource: 'ANAMNESIS' });
      }
      if (measurement) {
        await this.audit.recordRead(tx, {
          studentId,
          readerId: trainer.id,
          resource: 'BODY_MEASUREMENTS',
        });
      }
      return { anamnesis: current, latest: measurement };
    });
    const content = anamnesis ? revealContent(anamnesis.content, this.cipher, studentId) : null;
    const status = (
      await this.roster.statusesOf([
        { id: student.id, timezone: student.timezone, linkedSince: since },
      ])
    ).get(student.id);

    return {
      id: student.id,
      name: student.name,
      age: ageOn(student.birthDate, this.clock.now(), student.timezone),
      heightCm: student.heightCm,
      goal: student.goal ?? content?.objective.goal ?? null,
      level: student.level ?? content?.experience.level ?? null,
      status: status?.status ?? 'INACTIVE',
      statusReason: status?.reason ?? null,
      lastWorkoutAt: status?.lastWorkoutAt?.toISOString() ?? null,
      lastAccessAt: student.lastAccessAt?.toISOString() ?? null,
      link: { since: localDateOf(since, student.timezone) },
      latestMeasurement: latest
        ? {
            weightKg: Number(latest.weightKg.toString()),
            measuredAt: latest.measuredAt.toISOString(),
          }
        : null,
      anamnesisSummary: {
        hasAnamnesis: content !== null,
        painAlerts: content ? painAlerts(content) : [],
        updatedAt: anamnesis?.createdAt.toISOString() ?? null,
      },
      activeMesocycle: null,
      lastSession: null,
    };
  }
}
