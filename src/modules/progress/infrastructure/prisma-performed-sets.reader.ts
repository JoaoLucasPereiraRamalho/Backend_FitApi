import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/database/index.js';
import type {
  PerformedSetRow,
  PerformedSetsReader,
} from '../application/ports/performed-sets.reader.js';

interface SetRow {
  session_id: string;
  local_date: Date;
  exercise_id: string;
  exercise_name: string;
  muscle_group_key: string;
  load_kg: Prisma.Decimal;
  reps: number;
  is_extra: boolean;
}

const day = (value: string) => new Date(`${value}T00:00:00Z`);

/** Consultas agregadas sobre executed_sets/executed_sessions (exceção do progress, ESTRUTURA.md). */
@Injectable()
export class PrismaPerformedSetsReader implements PerformedSetsReader {
  constructor(private readonly prisma: PrismaService) {}

  private filterSql(filter: { exerciseId?: string; muscleGroup?: string }) {
    return Prisma.sql`
      ${filter.exerciseId ? Prisma.sql`AND st.exercise_id = ${filter.exerciseId}::uuid` : Prisma.empty}
      ${filter.muscleGroup ? Prisma.sql`AND ex.muscle_group_key = ${filter.muscleGroup}` : Prisma.empty}`;
  }

  async setsOf(
    studentId: string,
    from: string | null,
    filter: { exerciseId?: string; muscleGroup?: string },
  ): Promise<PerformedSetRow[]> {
    const rows = await this.prisma.$queryRaw<SetRow[]>`
      SELECT es.id AS session_id, es.local_date, st.exercise_id, ex.name AS exercise_name,
        ex.muscle_group_key, st.load_kg, st.reps, st.is_extra
      FROM executed_sessions es
      JOIN executed_sets st ON st.session_id = es.id
      JOIN exercises ex ON ex.id = st.exercise_id
      WHERE es.student_id = ${studentId}::uuid AND es.status = 'FINISHED' AND es.deleted_at IS NULL
        ${from ? Prisma.sql`AND es.local_date >= ${day(from)}` : Prisma.empty}
        ${this.filterSql(filter)}
      ORDER BY es.local_date, st.set_number`;
    return rows.map((row) => ({
      sessionId: row.session_id,
      localDate: row.local_date.toISOString().slice(0, 10),
      exerciseId: row.exercise_id,
      exerciseName: row.exercise_name,
      muscleGroupKey: row.muscle_group_key,
      loadKg: row.load_kg.toNumber(),
      reps: row.reps,
      isExtra: row.is_extra,
    }));
  }

  exercisesDone(studentId: string, limit: number): Promise<{ id: string; name: string }[]> {
    return this.prisma.$queryRaw<{ id: string; name: string }[]>`
      SELECT ex.id, ex.name FROM exercises ex
      JOIN (
        SELECT st.exercise_id, MAX(st.completed_at) AS last_at
        FROM executed_sets st JOIN executed_sessions es ON es.id = st.session_id
        WHERE es.student_id = ${studentId}::uuid AND es.status = 'FINISHED' AND es.deleted_at IS NULL
        GROUP BY st.exercise_id
      ) done ON done.exercise_id = ex.id
      ORDER BY done.last_at DESC
      LIMIT ${limit}`;
  }

  async finishedSessions(studentId: string, from: string, to: string): Promise<number> {
    return this.prisma.executedSession.count({
      where: {
        studentId,
        status: 'FINISHED',
        deletedAt: null,
        localDate: { gte: day(from), lte: day(to) },
      },
    });
  }

  async firstDate(
    studentId: string,
    filter: { exerciseId?: string; muscleGroup?: string },
  ): Promise<string | null> {
    const rows = await this.prisma.$queryRaw<{ first: Date | null }[]>`
      SELECT MIN(es.local_date) AS first
      FROM executed_sessions es
      JOIN executed_sets st ON st.session_id = es.id
      JOIN exercises ex ON ex.id = st.exercise_id
      WHERE es.student_id = ${studentId}::uuid AND es.status = 'FINISHED' AND es.deleted_at IS NULL
        ${this.filterSql(filter)}`;
    return rows[0]?.first?.toISOString().slice(0, 10) ?? null;
  }
}
